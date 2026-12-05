import asyncio
import plistlib
import socket
from copy import deepcopy
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from routes.surface_assessments import router
from services import surface_checks as checks
from test_assets_runs import setup
from test_projects import Collection, Cursor, ORG_B, matches, request


class ReviewCursor(Cursor):
    async def __aiter__(self):
        for doc in self.documents:
            yield doc


class ReviewCollection(Collection):
    def find(self, query, session=None):
        return ReviewCursor([doc for doc in self.documents if matches(doc, query)])

    async def find_one_and_update(self, query, update, return_document=False, session=None, upsert=False):
        before = await self.find_one(query)
        after = await super().find_one_and_update(query, update, session=session)
        if after is None and upsert:
            after = {**query, **update.get('$setOnInsert', {}), **update.get('$inc', {})}
            await self.insert_one(after, session=session)
        return after if return_document else before

    async def update_one(self, query, update, session=None, upsert=False):
        doc = next((doc for doc in self.documents if matches(doc, query)), None)
        if doc is None:
            assert upsert and session
            doc = {**query, **update['$setOnInsert']}
            self.documents.append(doc)
        doc.update(deepcopy(update['$set']))
        for field, change in update.get('$push', {}).items():
            doc[field] = (doc.get(field, []) + change['$each'])[change['$slice']:]


def test_website_review_from_registration_to_verified_fix(monkeypatch):
    app, db, identity = setup('security_analyst')
    app.include_router(router, prefix='/api/assets')
    db.projects, db.assets, db.findings = ReviewCollection(), ReviewCollection(), ReviewCollection()
    payload = {'kind': 'website', 'name': 'Portal', 'target': 'EXAMPLE.com'}
    register = lambda: request(app, 'POST', '/api/assets/surfaces', json=payload)
    result = register()
    assert result.status_code == 200, result.text
    asset = result.json()
    assert asset['target'] == 'https://example.com/' and register().json()['id'] == asset['id']
    history = f"/api/assets/{asset['id']}/configuration-reviews"
    headers = {'content-type': ['text/html'], 'content-security-policy': ["default-src 'self'"],
               'strict-transport-security': ['max-age=3600']}
    network = AsyncMock(return_value=(200, headers))
    monkeypatch.setattr(checks, 'read_headers', network)
    run = lambda key: request(app, 'POST', history, json={'request_id': str(key)})
    key = uuid4()
    first = run(key)
    assert first.status_code == 200, first.text
    assert first.json()['summary']['normalized_findings'] == 1
    assert run(key).json()['id'] == first.json()['id'] and network.await_count == 1
    assert db.findings.documents[0]['status'] == 'new'
    network.return_value = (302, {})
    assert run(uuid4()).json()['status'] == 'failed'
    assert db.findings.documents[0]['status'] == 'new'
    headers['x-content-type-options'] = ['nosniff']
    network.return_value = (200, headers)
    assert run(uuid4()).json()['summary']['normalized_findings'] == 0
    assert db.findings.documents[0]['status'] == 'resolved'
    del headers['x-content-type-options']
    assert run(uuid4()).status_code == 200
    assert len(db.findings.documents) == 1 and db.findings.documents[0]['status'] == 'new'
    identity['role'] = 'viewer'
    assert run(uuid4()).status_code == register().status_code == 403
    assert len(request(app, 'GET', history).json()) == 4
    identity.update(organizationId=ORG_B, role='security_analyst')
    assert request(app, 'GET', history).status_code == run(uuid4()).status_code == 404


@pytest.mark.parametrize('kind', ['android', 'ios'])
def test_mobile_release_review(kind):
    app, db, _ = setup('security_analyst')
    app.include_router(router, prefix='/api/assets')
    db.projects, db.assets, db.findings = ReviewCollection(), ReviewCollection(), ReviewCollection()
    target = 'com.company.app'
    asset = request(app, 'POST', '/api/assets/surfaces', json={'kind': kind, 'name': 'App', 'target': target}).json()
    url = f"/api/assets/{asset['id']}/configuration-reviews"
    xml = (f'<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{target}">'
           '<application android:debuggable="true"/></manifest>') if kind == 'android' else plistlib.dumps({
               'CFBundleIdentifier': target, 'NSAppTransportSecurity': {'NSAllowsArbitraryLoads': True}}).decode()
    payload = {'configuration': xml, 'request_id': str(uuid4())}
    response = request(app, 'POST', url, json=payload)
    assert response.status_code == 200, response.text
    assert response.json()['summary']['normalized_findings'] == 1
    assert xml not in str(db.security_runs.documents)
    assert request(app, 'POST', url, json={**payload, 'configuration': xml + ' '}).status_code == 409
    assert request(app, 'POST', url, json={**payload, 'request_id': str(uuid4()),
                   'configuration': xml.replace(target, 'com.other.app')}).status_code == 422


def test_private_dns_answer_blocks_entire_request(monkeypatch):
    async def exercise():
        addresses = [(socket.AF_INET, socket.SOCK_STREAM, 0, '', (ip, 443)) for ip in ['93.184.216.34', '127.0.0.1']]
        monkeypatch.setattr(asyncio.get_running_loop(), 'getaddrinfo', AsyncMock(return_value=addresses))
        connection = AsyncMock()
        monkeypatch.setattr(asyncio, 'open_connection', connection)
        with pytest.raises(HTTPException) as error:
            await checks.website_checks('https://example.com/')
        assert error.value.status_code == 422
        connection.assert_not_called()
    asyncio.run(exercise())


def test_web_check_pins_public_address_and_checks_only_the_supplied_page(monkeypatch):
    async def exercise():
        ip, host = '93.184.216.34', 'portal.example.com'
        resolution = AsyncMock(return_value=[(socket.AF_INET, socket.SOCK_STREAM, 0, '', (ip, 443))])
        monkeypatch.setattr(asyncio.get_running_loop(), 'getaddrinfo', resolution)
        reader = asyncio.StreamReader()
        reader.feed_data(b'HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nStrict-Transport-Security: max-age=0\r\n'
                         b'X-Content-Type-Options: nosniff\r\n\r\n')
        writer = Mock(drain=AsyncMock())
        connect = AsyncMock(return_value=(reader, writer))
        monkeypatch.setattr(asyncio, 'open_connection', connect)
        result, status = await checks.website_checks(f'https://{host}/portal')
        assert status == 200
        assert {item['rule']: item['outcome'] for item in result} == {
            'https': 'pass', 'hsts': 'attention', 'nosniff': 'pass', 'csp-header': 'attention'}
        connect.assert_awaited_once_with(ip, 443, limit=32768, ssl=checks.TLS_CONTEXT, server_hostname=host)
        assert writer.write.call_args.args[0].startswith(b'GET /portal HTTP/1.1\r\nHost: portal.example.com\r\n')
        writer.close.assert_called_once()
    asyncio.run(exercise())

@pytest.mark.parametrize('url', ['https://user:secret@example.com/', 'https://example.com:8443/',
                                'https://example.com/?token=abc', 'file:///x', 'https://localhost/'])
def test_reject_unsupported_url(url):
    with pytest.raises(ValueError):
        checks.normalize_target('website', url)


def test_mobile_xml_rejects_entities():
    with pytest.raises(ValueError):
        checks.mobile_checks('android', 'com.company.app', '<!DOCTYPE manifest [<!ENTITY data "value">]><manifest/>')
