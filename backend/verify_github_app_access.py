"""Check read-only GitHub App access without printing credentials or using MongoDB."""
import argparse
import asyncio

from core.database import load_backend_environment
from integrations.github.client import GitHubAPIError, GitHubAppClient
from integrations.github.config import GitHubAppSettings, GitHubConfigurationError


def describe_failure(stage, error):
    status = f'HTTP {error.status_code}' if error.status_code is not None else str(error)
    print(f'{stage} failed: {status}')


async def verify(repository, repository_id, branch):
    load_backend_environment()
    try:
        client = GitHubAppClient(GitHubAppSettings.from_environment(require_installation=True))
        installation = await client.get_installation()
    except GitHubConfigurationError as error:
        print(f'GitHub App configuration: {error}')
        return 1
    except GitHubAPIError as error:
        describe_failure('App authentication or installation lookup', error)
        return 1
    except (TypeError, ValueError):
        print('GitHub App configuration: the private key could not sign the request')
        return 1

    print(f"Installation verified for {installation['account_login']}")
    if installation['permissions'].get('contents') not in ('read', 'write'):
        print('The installation does not grant Contents read access.')
        return 1

    try:
        commit = await client.get_branch_head(repository, branch, read_repository_id=repository_id)
    except GitHubAPIError as error:
        describe_failure('Repository-scoped read', error)
        if error.status_code in (403, 404, 422):
            print('Check that this installation includes the repository and has accepted Contents read access.')
        return 1

    print(f'Read-only check passed: {repository} {branch} {commit}')
    return 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repository')
    parser.add_argument('repository_id', type=int)
    parser.add_argument('--branch', default='main')
    args = parser.parse_args()
    raise SystemExit(asyncio.run(verify(args.repository, args.repository_id, args.branch)))
