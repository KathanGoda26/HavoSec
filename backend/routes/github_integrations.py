from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query

from core.database import get_database
from core.domain_api import domain_operation, domain_scope
from integrations.github.config import GitHubAppSettings, GitHubConfigurationError
from models.github_integrations import (GitHubConnectResponse, GitHubIntegrationResponse,
                                        GitHubRepositoryAuthorizationUpdate, GitHubRepositoryPage,
                                        GitHubAuthorizationResult, GitHubScanPolicy)
from models.missions import MissionResponse
from mission_orchestration.github_scope import github_assessment_mode
from routes.projects import manage_projects
from services.github_baselines import GitHubBaselines
from repositories.github_integrations import GitHubIntegrationRepository
from utils.auth import connect_assets
from services.github_integrations import GitHubIntegrationService


router = APIRouter()


def github_service(db=Depends(get_database)):
    try:
        settings = GitHubAppSettings.from_environment()
    except GitHubConfigurationError as exc:
        raise RuntimeError("GitHub integration is not configured") from exc
    return GitHubIntegrationService(GitHubIntegrationRepository(db), settings)


@router.get("", response_model=GitHubIntegrationResponse | None)
async def get_integration(scope=Depends(domain_scope), service=Depends(github_service)):
    return await domain_operation(service.get(scope))


@router.post("/connect", response_model=GitHubConnectResponse)
async def connect_github(user=Depends(connect_assets), scope=Depends(domain_scope),
                         service=Depends(github_service)):
    return await domain_operation(service.begin_connection(scope, user["id"]))


@router.delete("", status_code=204, dependencies=[Depends(connect_assets)])
async def disconnect_github(scope=Depends(domain_scope), service=Depends(github_service)):
    await domain_operation(service.disconnect(scope))


@router.get("/callback", response_model=GitHubIntegrationResponse)
async def github_callback(state: str = Query(min_length=32, max_length=256),
                          installation_id: int = Query(gt=0),
                          user=Depends(connect_assets), scope=Depends(domain_scope),
                          service=Depends(github_service)):
    return await domain_operation(service.complete_connection(state, installation_id, scope, user["id"]))


@router.get("/repositories", response_model=GitHubRepositoryPage)
async def list_repositories(scope=Depends(domain_scope), service=Depends(github_service)):
    items = await service.repository.list_repositories(scope)
    from core.domain_api import document_view
    return {"items": [document_view(item) for item in items], "total": len(items)}


@router.post("/repositories/refresh", response_model=GitHubRepositoryPage)
async def refresh_repositories(user=Depends(connect_assets), scope=Depends(domain_scope),
                               service=Depends(github_service)):
    return await domain_operation(service.sync_repositories(scope))


def baselines(db=Depends(get_database)):
    return GitHubBaselines(db)


@router.get("/scan-policy", response_model=GitHubScanPolicy, dependencies=[Depends(manage_projects)])
async def get_scan_policy(scope=Depends(domain_scope), db=Depends(get_database)):
    org = await domain_operation(db.client_companies.find_one({'_id': ObjectId(scope.organization_id)}))
    return {'mode': await domain_operation(github_assessment_mode(db, org))}


@router.put("/scan-policy", response_model=GitHubScanPolicy, dependencies=[Depends(manage_projects)])
async def set_scan_policy(payload: GitHubScanPolicy, scope=Depends(domain_scope), db=Depends(get_database)):
    await domain_operation(db.github_scan_policies.update_one({'_id': ObjectId(scope.organization_id)},
        {'$set': {'mode': payload.mode}}, upsert=True))
    return payload


@router.get("/repositories/{repository_id}/baseline", response_model=MissionResponse | None)
async def get_baseline(repository_id: int, scope=Depends(domain_scope), service=Depends(baselines)):
    return await domain_operation(service.get(scope, repository_id))


@router.post("/repositories/{repository_id}/baseline", response_model=MissionResponse)
async def start_baseline(repository_id: int, user=Depends(connect_assets), scope=Depends(domain_scope),
                         service=Depends(baselines), after: str | None = Query(None, pattern='^[0-9a-f]{24}$')):
    return await domain_operation(service.start(scope, user['id'], repository_id, after))


@router.patch("/repositories/{repository_id}", response_model=GitHubAuthorizationResult)
async def authorize_repository(repository_id: int, payload: GitHubRepositoryAuthorizationUpdate,
                               user=Depends(connect_assets), scope=Depends(domain_scope),
                               service=Depends(github_service), scans=Depends(baselines)):
    repo = await domain_operation(service.authorize_repository(scope, repository_id, payload.authorized))
    if payload.authorized:
        try:
            mission = await domain_operation(scans.start(scope, user['id'], repository_id))
            repo['baseline_mission_id'] = mission['id']
        except HTTPException as exc:
            repo['baseline_error'] = exc.detail
    return repo
