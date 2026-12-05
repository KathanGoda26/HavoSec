from datetime import datetime, timezone
from hashlib import sha256
from typing import Literal
from uuid import UUID
from xml.etree.ElementTree import ParseError
from xml.parsers.expat import ExpatError

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from core.database import get_database
from core.domain_api import document_view, domain_operation, domain_scope
from models.activity import ActivityType
from models.assets import AssetResponse
from models.security_runs import SecurityRunResponse
from routes.assets import asset_service
from security_engine.storage import event
from services.project_resources import activity_event
from services.projects import project_event
from services.surface_checks import NAMES, WEB, mobile_checks, normalize_target, website_checks
from utils.auth import connect_assets

router = APIRouter()
SCANNER = 'configuration-review'


class SurfaceCreate(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    kind: Literal['website', 'web_app', 'android', 'ios']
    name: str = Field(min_length=1, max_length=200)
    target: str = Field(min_length=1, max_length=2000)


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: UUID
    configuration: str | None = Field(default=None, min_length=1, max_length=262144)


def digest(*parts):
    return sha256('\0'.join(parts).encode()).hexdigest()


def asset_kind(asset):
    if asset['type'] == 'domain':
        return 'website'
    if asset['type'] == 'application':
        kind = (asset.get('metadata') or {}).get('assessment_kind', 'web_app')
        return kind if isinstance(kind, str) and kind in ('android', 'ios', 'web_app') else None
    return None


def canonical(kind, target):
    try:
        return normalize_target(kind, target)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


async def register(db, scope, actor, payload):
    target = canonical(payload.kind, payload.target)
    asset_type = 'domain' if payload.kind == 'website' else 'application'
    project_id = ObjectId(digest('web-and-apps', scope.organization_id)[:24])
    async def save(session):
        now = datetime.now(timezone.utc)
        common = {'organization_id': scope.organization_id, 'status': 'active', 'created_at': now, 'updated_at': now}
        project = await db.projects.find_one_and_update(scope.query(_id=project_id),
            {'$inc': {'_relationship_version': 1}, '$setOnInsert': {**common, 'name': 'Websites and applications',
             'description': '', 'created_by': actor}}, upsert=True, session=session, return_document=ReturnDocument.BEFORE)
        if project is None:
            await db.activity_events.insert_one(project_event({**common, '_id': project_id}, actor, ActivityType.PROJECT_CREATED), session=session)
        elif project['status'] != 'active':
            raise HTTPException(409, 'The websites and applications project is archived.')
        matches = db.assets.find(scope.query(type=asset_type, status='active', target=target), session=session)
        async for asset in matches:
            if asset_kind(asset) == payload.kind and await db.projects.find_one(
                    scope.query(_id=ObjectId(asset['project_id']), status='active'), session=session):
                return document_view(asset)
        asset = {**common, '_id': ObjectId(), 'project_id': str(project_id), 'type': asset_type,
                 'name': payload.name, 'target': target, 'metadata': {'assessment_kind': payload.kind}}
        await db.assets.insert_one(asset, session=session)
        await db.activity_events.insert_one(activity_event(asset, actor, ActivityType.ASSET_CREATED, 'asset'), session=session)
        return document_view(asset)
    async with await db.client.start_session() as session:
        try:
            return await session.with_transaction(save)
        except DuplicateKeyError:
            # The first registration of a different asset can create this project concurrently.
            return await session.with_transaction(save)


@router.post('/surfaces', response_model=AssetResponse)
async def add_surface(payload: SurfaceCreate, user=Depends(connect_assets), scope=Depends(domain_scope), db=Depends(get_database)):
    return await domain_operation(register(db, scope, user['id'], payload))


@router.get('/{asset_id}/configuration-reviews', response_model=list[SecurityRunResponse])
async def history(asset_id: str, scope=Depends(domain_scope), assets=Depends(asset_service), db=Depends(get_database)):
    asset = await domain_operation(assets.get_document(scope, asset_id))
    query = scope.query(asset_ids=str(asset['_id']), project_id=asset['project_id'], scanner=SCANNER)
    runs = await domain_operation(db.security_runs.find(query).sort([('created_at', -1), ('_id', -1)]).limit(10).to_list(length=10))
    return [document_view(run) for run in runs]


async def assessment(db, assets, scope, actor, asset_id, payload):
    asset = await assets.get_document(scope, asset_id)
    kind = asset_kind(asset)
    if kind not in NAMES or asset['status'] != 'active':
        raise HTTPException(409, 'Select an active website or application for this check.')
    await assets.active_project(scope, asset['project_id'])
    target = canonical(kind, asset['target'])
    source = payload.configuration
    if (kind in WEB) != (source is None):
        raise HTTPException(422, 'Mobile apps require their release configuration. Website checks take only a URL.')
    asset_id = str(asset['_id'])
    run_id = ObjectId(digest(SCANNER, scope.organization_id, asset_id, str(payload.request_id))[:24])
    binding = digest(kind, target, source or '')
    query = scope.query(_id=run_id)
    def replay(run):
        if run.get('input_digest') != binding:
            raise HTTPException(409, 'The inputs for this request changed. Start a new check.')
        return document_view(run)
    existing = await db.security_runs.find_one(query)
    if existing:
        return replay(existing)
    started = datetime.now(timezone.utc)
    if kind in WEB:
        checks, status = await website_checks(target)
        context = {'http_status': status, 'coverage': 'One public page response, including its transport and security headers.'}
    else:
        if len(source.encode()) > 262144:
            raise HTTPException(422, 'The release configuration must fit within 256 KiB.')
        try:
            checks = mobile_checks(kind, target, source)
        except (ValueError, TypeError, AttributeError, ParseError, ExpatError, RecursionError) as exc:
            raise HTTPException(422, 'Check the XML release file and make sure its application identifier matches the asset.') from exc
        context = {'file_sha256': sha256(source.encode()).hexdigest(), 'coverage': 'Settings declared in the submitted release configuration.'}
    now = datetime.now(timezone.utc)
    failed = all(item['outcome'] == 'unknown' for item in checks) and kind in WEB
    summary = {**context, 'kind': kind, 'target': target, 'checks': checks,
               'normalized_findings': sum(item['outcome'] == 'attention' for item in checks)}
    run = {'_id': run_id, 'organization_id': scope.organization_id, 'project_id': asset['project_id'],
           'asset_ids': [asset_id], 'type': 'quick', 'requested_by': actor, 'status': 'failed' if failed else 'completed',
           'input_digest': binding, 'started_at': started, 'completed_at': now, 'created_at': started, 'updated_at': now,
           'progress': 100, 'summary': summary, 'error': checks[0]['detail'] if failed else None, 'scanner': SCANNER}
    async def save(session):
        await assets.repository.guard_project(scope, asset['project_id'], session)
        previous = await db.security_runs.find_one(query, session=session)
        if previous:
            return replay(previous)
        guarded = await db.assets.find_one_and_update(scope.query(_id=asset['_id'], status='active', updated_at=asset['updated_at']),
            {'$inc': {'_relationship_version': 1}, '$set': {'_last_configuration_review': started.isoformat()}},
            session=session, return_document=ReturnDocument.BEFORE)
        if not guarded:
            raise HTTPException(409, 'The asset changed during the review. Reload and try again.')
        if guarded.get('_last_configuration_review', '') > started.isoformat():
            raise HTTPException(409, 'A newer review already finished. Open its report or run a fresh check.')
        await db.security_runs.insert_one(run, session=session)
        for item in checks:
            await record_check(db, scope, asset, run, item, session)
        await db.activity_events.insert_one(event(run, 'security_run_failed' if failed else 'security_run_completed',
            f"{NAMES[kind]} configuration review {'failed' if failed else 'completed'}", now,
            {'asset_id': asset_id, 'findings': summary['normalized_findings']}), session=session)
        return document_view(run)
    async with await db.client.start_session() as session:
        return await session.with_transaction(save)


async def record_check(db, scope, asset, run, item, session):
    if item['outcome'] == 'unknown':
        return
    summary, now = run['summary'], run['completed_at']
    asset_id, run_id = str(asset['_id']), str(run['_id'])
    fingerprint = digest(scope.organization_id, asset_id, summary['kind'], summary['target'], item['rule'])
    query = scope.query(fingerprint=fingerprint)
    prior = await db.findings.find_one(query, session=session)
    metadata = {'rule_id': item['rule'], 'review_started_at': run['started_at'].isoformat(), 'review_run_id': run_id}
    if item['outcome'] == 'pass':
        if prior:
            await db.findings.update_one(query, {'$set': {'status': 'resolved', 'updated_at': now,
                'source_metadata': metadata, 'last_security_run_id': run_id}}, session=session)
        return
    fields = {'project_id': asset['project_id'], 'asset_id': asset_id, 'source': SCANNER, 'title': item['title'],
              'description': item['detail'] + ' ' + item['recommendation'], 'category': summary['kind'],
              'severity': item['severity'], 'location': summary['target'], 'last_detected_at': now,
              'updated_at': now, 'last_security_run_id': run_id, 'source_metadata': metadata,
              'evidence': {'rule_id': item['rule'], 'scanner_message': item['detail']},
              'status': prior['status'] if prior and prior['status'] != 'resolved' else 'new'}
    await db.findings.update_one(query, {'$set': fields, '$push': {'security_run_ids': {'$each': [run_id], '$slice': -1000}},
        '$setOnInsert': {'_id': ObjectId(), 'created_at': now, 'first_detected_at': now, 'security_run_id': run_id}},
        upsert=True, session=session)


@router.post('/{asset_id}/configuration-reviews', response_model=SecurityRunResponse)
async def review(asset_id: str, payload: ReviewInput, user=Depends(connect_assets), scope=Depends(domain_scope),
                 assets=Depends(asset_service), db=Depends(get_database)):
    return await domain_operation(assessment(db, assets, scope, user['id'], asset_id, payload))
