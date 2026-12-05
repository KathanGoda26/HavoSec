"""Admit the first read-only scan of an authorized repository in its workspace."""
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import HTTPException

from core.domain_api import document_view
from integrations.github.client import GitHubAPIError
from integrations.github.config import GitHubConfigurationError
from mission_orchestration.github_scope import authorized_github_scope, github_assessment_mode, resolve_github_commit
from mission_orchestration.plan import GITHUB_SCAN_MISSION
from models.activity import ActivityType
from repositories.missions import MissionRepository
from services.project_resources import activity_event
from services.projects import project_event


class GitHubBaselines:
    def __init__(self, db):
        self.db = db
        self.missions = MissionRepository(db)

    async def repository(self, scope, repository_id):
        integration = await self.db.github_integrations.find_one(scope.query(status='active'))
        repo = integration and await self.db.github_repositories.find_one(scope.query(
            integration_id=str(integration['_id']), repository_id=repository_id,
            authorized=True, connection_status='active'))
        if not repo:
            raise HTTPException(404, 'This workspace has no active authorization for this repository.')
        return repo

    @staticmethod
    def key(repo):
        # Colons reserve this key outside the public mission idempotency-key format.
        prefix = f"github-baseline:{repo['integration_id']}:{repo['repository_id']}"
        current = repo.get('scan_request_key', '')
        return current if current.startswith(prefix + ':') else prefix

    async def get(self, scope, repository_id):
        repo = await self.repository(scope, repository_id)
        mission = await self.missions.get_by_key(scope, self.key(repo))
        return document_view(mission) if mission else None

    async def start(self, scope, actor, repository_id, after=None):
        repo = await self.repository(scope, repository_id)
        key = self.key(repo)
        prior = await self.missions.get_by_key(scope, key)
        if prior and (not after or str(prior['_id']) != after):
            return document_view(prior)
        if after:
            if not prior or prior.get('status') in ('queued', 'running', 'awaiting_approval'):
                raise HTTPException(409, 'Wait for the current scan to finish before starting another.')
            key = f"github-baseline:{repo['integration_id']}:{repository_id}:{after}"
        org = await self.db.client_companies.find_one({'_id': ObjectId(scope.organization_id)})
        if await github_assessment_mode(self.db, org) == 'deny':
            raise HTTPException(403, 'Ask your company administrator to enable GitHub repository scans.')
        link = {'provider': 'github', 'repository_full_name': repo['full_name'],
                **{k: repo[k] for k in ('integration_id', 'repository_id', 'default_branch', 'connection_status')}}
        target = await authorized_github_scope(self.db, scope.organization_id, {'source_control': link})
        if not target:
            raise HTTPException(409, 'Refresh GitHub access and check the Contents read permission.')
        try:
            commit = await resolve_github_commit(target)
        except (GitHubAPIError, GitHubConfigurationError) as exc:
            raise HTTPException(502, 'GitHub could not confirm the default branch commit. Retry the first scan.') from exc

        async def save(session):
            # Serialize admissions across this installation, including simultaneous first assets.
            guard = await self.db.github_integrations.find_one_and_update(
                scope.query(_id=ObjectId(repo['integration_id']), status='active',
                            installation_id=target['installation_id']),
                {'$inc': {'_baseline_version': 1}}, session=session)
            allowed = await self.db.github_repositories.find_one_and_update(
                scope.query(_id=repo['_id'], authorized=True, integration_id=repo['integration_id'],
                            connection_status='active', full_name=repo['full_name'], default_branch=target['branch']),
                {'$inc': {'_baseline_version': 1}}, session=session)
            if not guard or not allowed:
                raise HTTPException(409, 'Repository access changed. Refresh GitHub access and try again.')
            prior = await self.db.missions.find_one(scope.query(request_key=key), session=session)
            if prior:
                return prior
            now = datetime.now(timezone.utc)
            asset = await self.db.assets.find_one(scope.query(type='repository', status='active', **{
                'source_control.provider': 'github', 'source_control.repository_id': repository_id,
            }), session=session)
            if not asset:
                url = 'https://github.com/' + repo['full_name']
                matches = await self.db.assets.find(scope.query(type='repository', status='active',
                    source_control=None, target={'$in': [url, url + '.git', repo['full_name']]}),
                    session=session).limit(2).to_list(length=2)
                if len(matches) > 1:
                    raise HTTPException(409, 'Several assets match this repository. Link the intended asset before scanning.')
                if matches:
                    asset = matches[0]
                    await self.db.assets.update_one(scope.query(_id=asset['_id']),
                        {'$set': {'source_control': link, 'updated_at': now}}, session=session)
                    asset.update(source_control=link, updated_at=now)
                    await self.db.activity_events.insert_one(activity_event(asset, actor, ActivityType.ASSET_UPDATED,
                                                                            'asset'), session=session)
            if asset and asset.get('source_control') != link:
                raise HTTPException(409, 'The asset link has changed. Relink the repository before scanning.')
            if not asset:
                asset = await self.register_asset(scope, actor, repo, link, now, session)
            mission = await self.missions.insert_with_start(scope, {
                '_id': ObjectId(), 'organization_id': scope.organization_id, 'project_id': asset['project_id'],
                'asset_id': str(asset['_id']), 'objective': ('Rescan of ' if after else 'First scan of ') + repo['full_name'],
                'mission_type': GITHUB_SCAN_MISSION, 'requested_by': actor, 'request_key': key,
                'github_scope': target, 'source_commit': commit, 'status': 'queued',
                'created_at': now, 'updated_at': now,
            }, session)
            if after:
                await self.db.github_repositories.update_one(scope.query(_id=repo['_id']),
                    {'$set': {'scan_request_key': key}}, session=session)
            return mission

        async with await self.db.client.start_session() as session:
            return document_view(await session.with_transaction(save))

    async def register_asset(self, scope, actor, repo, link, now, session):
        project = await self.db.projects.find_one(scope.query(status='active', managed_group='github'), session=session)
        common = {'organization_id': scope.organization_id, 'status': 'active', 'created_at': now, 'updated_at': now}
        if not project:
            project = {**common, '_id': ObjectId(), 'name': 'GitHub repositories', 'description': '',
                       'created_by': actor, 'managed_group': 'github'}
            await self.db.projects.insert_one(project, session=session)
            await self.db.activity_events.insert_one(project_event(project, actor, ActivityType.PROJECT_CREATED),
                                                     session=session)
        asset = {**common, '_id': ObjectId(), 'project_id': str(project['_id']), 'name': repo['full_name'],
                 'type': 'repository', 'target': 'https://github.com/' + repo['full_name'],
                 'metadata': {}, 'source_control': link}
        await self.db.assets.insert_one(asset, session=session)
        await self.db.activity_events.insert_one(activity_event(asset, actor, ActivityType.ASSET_CREATED, 'asset'),
                                                 session=session)
        return asset
