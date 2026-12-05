from types import SimpleNamespace
from unittest.mock import AsyncMock
import asyncio
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import tarfile

from bson import ObjectId

from routes.github_integrations import github_service, router
from services import github_baselines
from security_engine.verification import check_github_comparison, compare_semgrep
from test_assets_runs import setup
from test_projects import Collection, ORG_A, ORG_B, request
from test_findings_remediations import setup as finding_setup
from mission_orchestration.fixture_assessment import new_assessment_report, populate_scan_report, SCANNER_VERSION
from mission_orchestration.github_results import publish_scan_results
from mission_orchestration import github_scope
from mission_orchestration.fixture_assessment import IsolatedSemgrepScanner
from models.remediations import RemediationProposal
from security_engine.remediation_pipeline import RemediationPipeline
from security_engine.remediation_workspace import PatchApplicator, RemediationWorkspace
from security_engine.scanners.semgrep import RULES


def test_analyst_first_scan_rolls_back_then_replays_without_another_scan(monkeypatch):
    app, db, user = setup()
    app.include_router(router, prefix='/api/integrations/github')
    for name in ('missions', 'mission_outbox', 'github_integrations', 'github_repositories'):
        setattr(db, name, Collection())
    installation = ObjectId()
    db.github_integrations.documents = [{'_id': installation, 'organization_id': ORG_A, 'status': 'active',
                                         'installation_id': 42, 'permissions': {'contents': 'read'}}]
    repo = {'_id': ObjectId(), 'organization_id': ORG_A, 'integration_id': str(installation), 'repository_id': 123,
            'default_branch': 'main', 'full_name': 'sample/app', 'connection_status': 'active', 'authorized': True}
    db.github_repositories.documents = [repo]
    head = AsyncMock(return_value='a' * 40)
    monkeypatch.setattr(github_baselines, 'resolve_github_commit', head)
    path = '/api/integrations/github/repositories/123/baseline'
    user['role'] = 'security_analyst'
    github = AsyncMock()
    timestamp = datetime.now(timezone.utc)
    github.authorize_repository.side_effect = lambda *_: {**repo, 'id': str(repo['_id']), 'private': True,
        'last_synced_at': timestamp, 'updated_at': timestamp, 'created_at': timestamp}
    app.dependency_overrides[github_service] = lambda: github
    access_path = path.removesuffix('/baseline')
    first = request(app, 'PATCH', access_path, json={'authorized': True})
    assert first.json()['authorized'] and first.json()['baseline_error'] and not first.json()['baseline_mission_id']
    assert request(app, 'POST', path).status_code == 403
    db.client_companies.documents[0]['mission_policy'] = {'github_assessment': 'require_approval'}
    db.mission_outbox.fail_insert = True
    assert request(app, 'POST', path).status_code == 503
    assert not (db.projects.documents or db.assets.documents or db.missions.documents)
    db.mission_outbox.fail_insert = False
    started = request(app, 'POST', path)
    assert started.status_code == 200, started.text
    assert started.json()['source_commit'] == 'a' * 40
    assert request(app, 'POST', path).json() == started.json()
    replay = request(app, 'PATCH', access_path, json={'authorized': True})
    assert replay.json()['baseline_mission_id'] == started.json()['id'] and not replay.json()['baseline_error']
    assert head.await_count == 2
    assert len(db.projects.documents) == len(db.assets.documents) == len(db.mission_outbox.documents) == 1
    user['role'] = 'viewer'
    assert request(app, 'GET', path).json() == started.json()
    assert request(app, 'POST', path).status_code == 403
    user['organizationId'] = ORG_B
    assert request(app, 'GET', path).status_code == 404
    user.update(role='security_analyst', organizationId=ORG_A)
    db.github_repositories.documents[0]['authorized'] = False
    assert request(app, 'POST', path).status_code == 404


def test_verification_requires_equal_coverage_and_removal_of_the_match():
    hit = {'check_id': 'rule', 'path': 'app.py', 'start': {'line': 2}}
    finding = {'evidence': {'rule_id': 'rule', 'path': 'app.py', 'start_line': 2}}
    def scan(paths, results):
        return SimpleNamespace(scanner='semgrep', scanner_version='1', results=results, errors=[],
                               metadata={'scanned_paths': paths})
    before = scan(['app.py'], [hit])
    for after, status in [(scan([], []), 'inconclusive'),
                          (scan(['app.py'], [{**hit, 'start': {'line': 3}}]), 'failed'),
                          (scan(['app.py'], []), 'verified')]:
        result = compare_semgrep(str(ObjectId()), finding, before, after)
        assert check_github_comparison(result, finding, before, after).status == status


def test_review_requires_the_current_commit_and_keeps_the_analyst_patch():
    app, db, user, _, finding_id, _ = finding_setup()
    source = db.findings.documents[0]
    mission_id = ObjectId()
    commit = 'c' * 40
    source.update(source_metadata={'mission_id': str(mission_id), 'commit_sha': commit},
                  evidence={'path': 'app.py'})
    db.missions = Collection()
    db.missions.documents = [{'_id': mission_id, 'organization_id': ORG_A, 'assessment_report': {'status': 'complete'}}]
    patch = '--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-old\n+new  \n'
    payload = {'finding_id': finding_id, 'summary': 'Review fix', 'patch': patch, 'expected_commit': 'd' * 40}
    user['role'] = 'security_analyst'
    assert request(app, 'POST', '/api/remediations', json=payload).status_code == 409
    payload['expected_commit'] = commit
    response = request(app, 'POST', '/api/remediations', json=payload)
    assert response.status_code == 201, response.text
    item = response.json()
    assert item['proposal']['patch'] == patch
    assert item['verification_status'] == 'not_started'
    endpoint = '/api/remediations/' + item['id']
    assert request(app, 'PATCH', endpoint, json={'status': 'approved'}).status_code == 409
    user['role'] = 'viewer'
    assert request(app, 'POST', endpoint + '/verify').status_code == 403
    user['role'] = 'security_analyst'
    assert request(app, 'POST', endpoint + '/verify').json()['verification_status'] == 'queued'


def test_scan_writes_findings_run_and_review_evidence_together(tmp_path):
    now = datetime.now(timezone.utc)
    mission = {'_id': ObjectId(), 'organization_id': ORG_A, 'project_id': str(ObjectId()),
               'asset_id': str(ObjectId()), 'created_at': now, 'requested_by': 'analyst'}
    source = b'value = read_input()\n'
    (tmp_path / 'app.py').write_bytes(source)
    scan = SimpleNamespace(scanner_version=SCANNER_VERSION, errors=[], completed_at=now,
        metadata={'scanned_paths': ['app.py']}, results=[{'check_id': 'example.rule', 'path': 'app.py',
        'start': {'line': 1}, 'end': {'line': 1}, 'extra': {'message': 'Review input', 'severity': 'WARNING'}}])
    report = new_assessment_report('c' * 40, ['app.py'])
    report.update(repository='sample/app', branch='main', rules_sha256='a' * 64)
    scanner = AsyncMock()
    scanner.scan.return_value = scan
    asyncio.run(populate_scan_report(report, mission, SimpleNamespace(repository=tmp_path), scanner,
                                    repository='sample/app', branch='main'))
    db = AsyncMock()
    finding_id = ObjectId()
    async def upsert(query, update, **kwargs):
        return {**update['$set'], **query, '_id': finding_id}
    db.findings.find_one_and_update.side_effect = upsert
    session = object()
    asyncio.run(publish_scan_results(db, mission, report, session))
    assert report['observations'][0]['finding_id'] == str(finding_id)
    assert report['observations'][0]['evidence_sha256'] == sha256(source).hexdigest()
    saved = db.security_runs.insert_one.await_args.args[0]
    assert saved['_id'] == mission['_id'] and saved['summary']['finding_count'] == 1
    before = db.scanner_results.insert_one.await_args.args[0]
    assert before['security_run_id'] == str(mission['_id']) and before['results'][0]['path'] == 'app.py'
    assert db.findings.update_one.await_args.args[1]['$set']['validation']['status'] == 'likely'
    for operation in (db.security_runs.insert_one, db.findings.find_one_and_update, db.scanner_results.insert_one):
        assert operation.await_args.kwargs['session'] is session


def test_github_verifier_applies_patch_only_to_workspace_copy(tmp_path, monkeypatch):
    target = {'repository_id': 12, 'repository': 'sample/app'}
    commit = 'a' * 40
    source = b'count = 1\n'
    async def archive(name, repo_id, sha, output, limit):
        assert (name, repo_id, sha) == ('sample/app', 12, commit)
        with tarfile.open(output, 'w:gz') as bundle:
            entry = tarfile.TarInfo('snapshot/app.py')
            entry.size = len(source)
            bundle.addfile(entry, BytesIO(source))
    monkeypatch.setattr(github_scope, 'github_read_client', lambda _: SimpleNamespace(download_readonly_archive=archive))
    baseline = {'status': 'complete', 'rules_sha256': sha256(RULES.read_bytes()).hexdigest()}
    mission = {'github_scope': target, 'source_commit': commit, 'assessment_report': baseline}
    evidence = {'path': 'app.py', 'rule_id': 'sample.rule', 'start_line': 1}
    hit = {'path': 'app.py', 'check_id': evidence['rule_id'], 'start': {'line': 1}}
    shape = {'metadata': {'scanned_paths': ['app.py']}, 'errors': [], 'scanner': 'semgrep', 'scanner_version': SCANNER_VERSION}
    before = SimpleNamespace(**shape, results=[hit])
    async def after_scan(scanner, workspace):
        assert scanner.targets == ['app.py']
        assert (workspace.repository / 'app.py').read_text(encoding='utf-8') == 'count = 2\n'
        assert (workspace.repository.parent / 'original' / 'app.py').read_bytes() == source
        assert (workspace.artifacts / 'rules.yml').read_bytes() == RULES.read_bytes()
        return SimpleNamespace(**shape, results=[])
    monkeypatch.setattr(IsolatedSemgrepScanner, 'scan', after_scan)
    proposal = RemediationProposal(summary='Change count', explanation='Analyst patch', affected_files=['app.py'],
        patch='--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-count = 1\n+count = 2\n',
        expected_security_effect='Remove the match', confidence=1)
    record = {'_id': ObjectId(), 'source_commit': commit, 'github_mission_id': str(ObjectId())}
    storage = AsyncMock()
    storage.load_remediation_context.return_value = (mission, {'evidence': evidence}, proposal, before)
    worker = RemediationPipeline(storage, None, None, PatchApplicator(),
        lambda id: RemediationWorkspace(id, parent=tmp_path), {}, timeout=30, patch_max_bytes=4096, patch_max_files=1)
    assert asyncio.run(worker.process(record)) == 'verified'
    assert storage.complete_remediation.await_args.args[1].original_finding_present is False
    assert not list(tmp_path.iterdir())
