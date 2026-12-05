"""Expose a completed GitHub assessment in Security Runs and Findings."""
from bson import ObjectId
from pymongo import ReturnDocument

from security_engine.validation import validate_finding
from security_engine.storage import event


async def publish_scan_results(db, mission, report, session):
    run_id = str(mission['_id'])
    org = mission['organization_id']
    scope = {'organization_id': org, 'project_id': mission['project_id']}
    now = report['captured_at']
    complete = report['status'] == 'complete'
    summary = {'commit_sha': report['commit_sha'], 'repository': report['repository'], 'mission_id': run_id,
               'finding_count': len(report['observations']), 'scanned_files': len(report['coverage']['scanned']),
               'gaps': report['gaps']}
    await db.security_runs.insert_one({
        **scope, '_id': mission['_id'], 'asset_ids': [mission['asset_id']], 'type': 'standard',
        'status': 'completed' if complete else 'failed', 'requested_by': mission['requested_by'],
        'started_at': mission['created_at'], 'completed_at': now, 'progress': 100,
        'created_at': mission['created_at'], 'updated_at': now, 'summary': summary,
        'error': None if complete else 'Incomplete coverage. See the scan report.',
        'commit_sha': report['commit_sha'], 'scanner': report['scanner'], 'scanner_version': report['scanner_version'],
        'analysis_mode': 'deterministic_only',
    }, session=session)
    await db.activity_events.insert_one(event(mission, 'security_run_completed' if complete else 'security_run_failed',
        'GitHub scan completed' if complete else 'GitHub scan finished with coverage gaps', now, summary),
        session=session)
    if complete:
        # Verification compares rule identities, locations and severity. Keep source text out of the record.
        results = [{'check_id': hit['rule_id'], 'path': hit['path'], 'start': {'line': hit['start_line']},
                    'end': {'line': hit['end_line']}, 'extra': {'severity': hit['severity'].upper()}}
                   for hit in report['observations']]
        await db.scanner_results.insert_one({
            **scope, '_id': ObjectId(), 'asset_id': mission['asset_id'], 'security_run_id': run_id,
            'created_at': now, 'started_at': mission['created_at'], 'completed_at': now, 'exit_code': 0,
            'scanner': report['scanner'], 'scanner_version': report['scanner_version'],
            'configuration': 'havosec-semgrep-v1', 'results': results, 'errors': [],
            'metadata': {'scanned_paths': report['coverage']['scanned'], 'result_count': len(results),
                         'rules_sha256': report['rules_sha256']},
        }, session=session)
    for hit in report['observations']:
        evidence = {k: hit[k] for k in ('rule_id', 'path', 'start_line', 'end_line', 'snippet_sha256', 'evidence_sha256')}
        evidence['scanner_message'] = hit['message']
        fields = {**scope, 'asset_id': mission['asset_id'], 'source': report['scanner'],
                  'title': hit['message'][:300], 'description': hit['message'], 'category': hit['rule_id'],
                  'severity': hit['severity'], 'affected_component': hit['path'], 'evidence': evidence,
                  'location': f"{hit['path']}:{hit['start_line']}-{hit['end_line']}",
                  'last_security_run_id': run_id, 'updated_at': now, 'last_detected_at': now,
                  'source_metadata': {'commit_sha': report['commit_sha'], 'mission_id': run_id,
                                      'repository': report['repository'], 'branch': report['branch'],
                                      'rule_id': hit['rule_id']}}
        finding = await db.findings.find_one_and_update(
            {'organization_id': org, 'fingerprint': hit['fingerprint']},
            {'$set': fields, '$addToSet': {'security_run_ids': run_id},
             '$setOnInsert': {'_id': ObjectId(), 'security_run_id': run_id, 'first_detected_at': now,
                              'created_at': now, 'status': 'new'}},
            upsert=True, return_document=ReturnDocument.AFTER, session=session)
        hit['finding_id'] = str(finding['_id'])
        validation = validate_finding(finding, mission['requested_by'])
        await db.findings.update_one({'_id': finding['_id'], 'organization_id': org},
                                     {'$set': {'validation': validation.model_dump()}}, session=session)
