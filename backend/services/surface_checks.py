"""Read one public page's response headers or inspect a supplied mobile release configuration."""
import asyncio
import ipaddress
import plistlib
import re
import socket
import ssl
from urllib.parse import quote, urlsplit, urlunsplit
from xml.etree import ElementTree

from fastapi import HTTPException


WEB = {'website', 'web_app'}
NAMES = {'website': 'Website', 'web_app': 'Web application', 'android': 'Android application', 'ios': 'iOS application'}
ANDROID = '{http://schemas.android.com/apk/res/android}'
TLS_CONTEXT = ssl.create_default_context()
PLIST_DOCTYPE = '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'


def public_address(raw):
    ip = ipaddress.ip_address(raw)
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_link_local or ip.is_loopback or
        isinstance(ip, ipaddress.IPv6Address) and (ip.ipv4_mapped or ip.sixtofour or ip.teredo or
        ip in ipaddress.ip_network('64:ff9b::/96') or ip in ipaddress.ip_network('64:ff9b:1::/48')))


def normalize_target(kind, value):
    if kind not in WEB:
        component = r'[A-Za-z][A-Za-z0-9_]*' if kind == 'android' else r'[A-Za-z0-9-]+'
        if len(value) > 255 or not re.fullmatch(rf'{component}(?:\.{component})+', value):
            raise ValueError('Enter the application package or bundle identifier, such as com.company.app.')
        return value
    if not value or '\\' in value or any(c.isspace() or ord(c) < 32 for c in value):
        raise ValueError('Enter a valid public website URL.')
    url = urlsplit(value if '://' in value else 'https://' + value)
    host = (url.hostname or '').rstrip('.').encode('idna').decode().lower()
    if (url.scheme not in ('http', 'https') or url.username is not None or url.password is not None
            or url.query or url.fragment or url.port not in (None, 443 if url.scheme == 'https' else 80)
            or len(host) > 253 or '.' not in host or not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
            for label in host.split('.'))):
        raise ValueError('Use a public HTTP or HTTPS hostname and path, without credentials, custom ports, a query or a fragment.')
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None and not public_address(host):
        raise ValueError('Enter a publicly routable website address.')
    target = urlunsplit((url.scheme, host, quote(url.path or '/', safe="/%:@!$&'()*+,;=-._~"), '', ''))
    if len(target) > 2048:
        raise ValueError('The encoded public page URL exceeds 2048 characters.')
    return target


async def read_headers(target):
    url = urlsplit(target)
    host = url.hostname
    secure = url.scheme == 'https'
    port = 443 if secure else 80
    async with asyncio.timeout(7):
        addresses = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
        if not addresses or not all(public_address(entry[4][0]) for entry in addresses):
            raise HTTPException(422, 'This check requires a publicly routable website.')
        # Pin the resolved address while validating TLS against the original hostname.
        ips = list(dict.fromkeys(entry[4][0] for entry in addresses))
        for index, ip in enumerate(ips):
            try:
                reader, writer = await asyncio.open_connection(ip, port, limit=32768,
                    ssl=TLS_CONTEXT if secure else None, server_hostname=host if secure else None)
                break
            except ssl.SSLError:
                raise
            except OSError:
                if index == len(ips) - 1:
                    raise
        try:
            writer.write(f'GET {url.path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: HavoSec/1.0\r\nAccept: text/html\r\nConnection: close\r\n\r\n'.encode('ascii'))
            await writer.drain()
            raw = await reader.readuntil(b'\r\n\r\n')
        finally:
            writer.close()
        first, *lines = raw.decode('iso-8859-1').split('\r\n')
        match = re.fullmatch(r'HTTP/1\.[01] ([1-5][0-9]{2})(?: .*)?', first)
        if not match:
            raise ValueError('Invalid HTTP response')
        headers = {}
        for line in filter(None, lines):
            name, separator, value = line.partition(':')
            if not separator or not re.fullmatch(r"[!#$%&'*+.^_`|~0-9A-Za-z-]+", name):
                raise ValueError('Invalid HTTP header')
            headers.setdefault(name.lower(), []).append(value.strip())
        return int(match[1]), headers


def check(rule, title, outcome, detail, fix='', severity='medium'):
    return dict(rule=rule, title=title, outcome=outcome, detail=detail, recommendation=fix, severity=severity)


async def website_checks(target):
    try:
        status, headers = await read_headers(target)
    except (OSError, ValueError, TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
        return [check('response', 'Website response', 'unknown',
                      'Could not read a valid response. Check DNS, connectivity and the TLS certificate.')], None
    if not 200 <= status < 300:
        reason = 'Register the final page URL.' if 300 <= status < 400 else 'Check the URL and public page availability.'
        return [check('response', 'Website response', 'unknown', f'The page returned HTTP {status}. {reason}')], status
    secure = target.startswith('https://')
    checks = [check('https', 'HTTPS transport', 'pass' if secure else 'attention',
                    'Connected with a validated TLS certificate.' if secure else 'The page was served over HTTP.',
                    'Serve the page over HTTPS and redirect HTTP traffic to it.')]
    if secure:
        hsts = (headers.get('strict-transport-security') or [''])[0]
        ages = [m[1] or m[2] for part in hsts.split(';')
                if (m := re.fullmatch(r'\s*max-age\s*=\s*(?:([0-9]+)|"([0-9]+)")\s*', part, re.I))]
        active = len(ages) == 1 and bool(ages[0].strip('0'))
        checks.append(check('hsts', 'Strict transport security', 'pass' if active else 'attention',
                            'A positive max-age was returned.' if active else 'No active HSTS max-age was observed.',
                            'Set Strict-Transport-Security with a positive max-age after verifying HTTPS coverage.'))
    nosniff = headers.get('x-content-type-options', [])
    valid = len(nosniff) == 1 and nosniff[0].lower() == 'nosniff'
    checks.append(check('nosniff', 'MIME sniffing protection', 'pass' if valid else 'attention',
                        'The response specifies nosniff.' if valid else 'The response lacks a valid nosniff directive.',
                        'Send X-Content-Type-Options with the value nosniff.', 'low'))
    mime = (headers.get('content-type') or [''])[0].split(';')[0].strip().lower()
    if mime in ('text/html', 'application/xhtml+xml'):
        present = any(headers.get('content-security-policy', []))
        checks.append(check('csp-header', 'Content Security Policy response header', 'pass' if present else 'attention',
            'An enforcement header is present. Policy strength was not evaluated.' if present else 'No enforcement header was returned for this HTML page.',
            'Review the page’s script and resource requirements and deploy an appropriate Content-Security-Policy header.', 'low'))
    return checks, status


def mobile_checks(kind, target, source):
    # Accept exported XML only. The standard plist doctype is descriptive and can be removed.
    xml = source.lstrip('\ufeff').replace(PLIST_DOCTYPE, '', 1)
    if '\x00' in xml or re.search(r'<!\s*(DOCTYPE|ENTITY)', xml, re.I):
        raise ValueError('Upload a UTF-8 XML configuration without custom document types or entities.')
    if kind == 'android':
        root = ElementTree.fromstring(xml)
        app = root.find('application')
        if root.tag != 'manifest' or root.get('package') != target or app is None:
            raise ValueError('The release manifest must contain an application and match the registered package.')
        debug = app.get(ANDROID + 'debuggable', 'false')
        clear = app.get(ANDROID + 'usesCleartextTraffic')
        scoped = app.get(ANDROID + 'networkSecurityConfig')
        return [
            check('android-debug', 'Release debugging', {'true':'attention', 'false':'pass'}.get(debug, 'unknown'),
                  'Debugging is enabled.' if debug == 'true' else 'Debugging is disabled by the manifest or platform default.' if debug == 'false' else 'The flag references a build resource.',
                  'Disable android:debuggable in the release build.', 'high'),
            check('android-cleartext', 'Cleartext traffic declaration',
                  'unknown' if scoped else {'true':'attention', 'false':'pass'}.get(clear, 'unknown'),
                  'A separate network security configuration controls this setting.' if scoped else
                  {'true':'The manifest explicitly permits cleartext traffic.', 'false':'The manifest explicitly disables cleartext traffic.'}.get(clear, 'The effective policy depends on the target SDK or build resources.'),
                  'Restrict cleartext traffic in the release network security configuration.')]
    try:
        plist = plistlib.loads(xml.encode(), fmt=plistlib.FMT_XML)
    except (ValueError, TypeError, OverflowError, IndexError, KeyError, RecursionError, plistlib.InvalidFileException) as exc:
        raise ValueError('Upload a valid XML Info.plist.') from exc
    if not isinstance(plist, dict) or plist.get('CFBundleIdentifier') != target:
        raise ValueError('The built Info.plist must match the registered bundle identifier.')
    ats = plist.get('NSAppTransportSecurity', {})
    if not isinstance(ats, dict):
        raise ValueError('NSAppTransportSecurity must be a dictionary.')
    enabled = ats.get('NSAllowsArbitraryLoads', False)
    exceptions = ats.get('NSExceptionDomains', {})
    return [check('ios-ats', 'Global transport exception',
                  'attention' if enabled is True else 'pass' if enabled is False else 'unknown',
                  'The app declares a global arbitrary-loads exception.' if enabled is True else
                  'No global arbitrary-loads exception was declared.' if enabled is False else 'The setting has an unexpected type.',
                  'Remove the global exception and document any required domain-specific exceptions.'),
            check('ios-ats-domains', 'Domain-specific transport exceptions', 'unknown' if exceptions else 'pass',
                  'Review the domain-specific settings in the release configuration.' if exceptions else 'No domain-specific transport exceptions were declared.')]
