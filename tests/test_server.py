"""Rehearse a policy lookup without any account, real gateway or network access."""
from base64 import b64encode
import copy
import json
import subprocess
from threading import Thread
import unittest
from unittest.mock import patch
from http.client import HTTPConnection

import server
from planner import make_plan, plan_profiles


class Rules(unittest.TestCase):
    def setUp(self):
        self.local = json.loads(server.RULE_FILE.read_bytes())
        self.connected = {'match':'connected', 'connector':{'gateway_base_url':'https://gateway.invalid/github'}}
        self.record = {'path':'rules/print.json', 'encoding':'base64', 'sha':'a'*40}

    def lookup(self, rule_data, **metadata):
        def read(gateway):
            self.assertEqual(gateway, self.connected['connector']['gateway_base_url'])
            return {**self.record, 'content':b64encode(json.dumps(rule_data).encode()).decode(), **metadata}
        return server.resolve(lambda:self.connected, read)

    def test_gateway_uses_only_the_fixed_public_profile_on_both_sprite_generations(self):
        for origin in ('http://sprite.internal','https://api.sprites.dev'):
            gateway = origin + '/v1/gateway/github/example-id/'
            with patch.object(server,'build_opener') as build:
                open_request = build.return_value.open
                open_request.return_value.__enter__.return_value.read.return_value = b'{"ok":true}'
                self.assertEqual(server.read_connector(gateway), {'ok':True})
                request = open_request.call_args.args[0]
                self.assertEqual(request.full_url, gateway.rstrip('/') + server.RESOURCE)
                self.assertEqual(request.get_method(), 'GET')
                self.assertFalse(request.has_header('Authorization'))
                self.assertIsNone(request.data)

    def test_live_data_changes_the_policy_and_includes_a_receipt(self):
        edited = copy.deepcopy(self.local)
        edited['profiles'][0]['dpi'] = 360
        result = self.lookup(edited)
        self.assertEqual(result['rules']['profiles'][0]['dpi'], 360)
        self.assertEqual(result['source']['mode'], 'connector')
        self.assertEqual(result['source']['blob'], self.record['sha'])
        self.assertNotIn('gateway.invalid', json.dumps(result))

    def test_no_available_connector_is_mistaken_for_a_live_read(self):
        for status in ('available', 'none', 'restricted', 'unexpected'):
            with self.subTest(status=status):
                result = server.resolve(lambda:{'match':status}, lambda _:self.fail('unexpected read'))
                self.assertEqual(result['rules'], self.local)
                self.assertEqual(result['source']['mode'], 'bundled')
                self.assertNotIn('blob', result['source'])
        self.assertEqual(server.resolve(lambda:None)['source']['status'], 'offline')

    def test_malformed_profiles_do_not_override_the_defaults(self):
        for change in ({'width':221}, {'pt':False}, {'pt':float('nan')}, {'dpi':0},
                       {'title':'text with markup <a>'}, {'id':'x y'}, {'extra':2}):
            with self.subTest(change=change):
                edited = copy.deepcopy(self.local)
                edited['profiles'][0].update(change)
                result = self.lookup(edited)
                self.assertEqual(result['source']['mode'], 'bundled')
                self.assertEqual(result['rules'], self.local)

    def test_duplicate_ids_and_wrong_resources_are_not_applied(self):
        duplicated = copy.deepcopy(self.local)
        duplicated['profiles'].append(duplicated['profiles'][0])
        self.assertEqual(self.lookup(duplicated)['source']['mode'], 'bundled')
        for change in ({'path':'other.json'}, {'encoding':'none'}, {'sha':'unknown'}, {'content':'!!!'}):
            self.assertEqual(self.lookup(self.local, **change)['source']['mode'], 'bundled')

    def test_unavailable_gateway_does_not_disclose_error_details(self):
        def timeout(_):
            raise subprocess.TimeoutExpired('internal details', 3)
        result = server.resolve(lambda:self.connected, timeout)
        self.assertEqual(result['source']['status'], 'unavailable')
        self.assertNotIn('internal details', json.dumps(result))

    def test_cache_refreshes_the_fallback_so_a_new_connection_can_take_effect(self):
        offline = server.resolve(lambda:None)
        live = self.lookup(self.local)
        for payload in (offline, live):
            payload['plans'] = plan_profiles(payload['rules'])
        cache = server.PolicyCache()
        with patch.object(server,'resolve',side_effect=[offline,live,live]) as fetch:
            with patch.object(server,'monotonic',return_value=1) as now:
                self.assertEqual(json.loads(cache.get()), offline)
                now.return_value = 90
                self.assertEqual(json.loads(cache.get()), offline)
                now.return_value = 91
                self.assertEqual(json.loads(cache.get()), live)
                now.return_value = 1290
                self.assertEqual(json.loads(cache.get()), live)
                self.assertEqual(fetch.call_count, 2)
                now.return_value = 1291
                cache.get()
                self.assertEqual(fetch.call_count, 3)


class Planner(unittest.TestCase):
    def test_sheet_and_single_column_take_different_routes(self):
        rules = json.loads(server.RULE_FILE.read_bytes())
        plans = plan_profiles(rules)
        self.assertEqual(plans['spread']['layout'],'grid')
        self.assertEqual(plans['column']['layout'],'stack')
        self.assertEqual([trial['fits'] for trial in plans['column']['tried']],[False,True])
        for profile in rules['profiles']:
            plan = plans[profile['id']]
            self.assertGreaterEqual(plan['expectedPt'],profile['pt'])
            self.assertGreaterEqual(plan['expectedPpi'],profile['dpi'])

    def test_changed_preset_triggers_replanning_or_manual_review(self):
        grid = make_plan({'width':170,'pt':7,'dpi':650})
        self.assertEqual(grid['pixels'],1760)
        self.assertEqual(make_plan({'width':170,'pt':10,'dpi':300})['layout'],'grid')
        self.assertEqual(make_plan({'width':170,'pt':11,'dpi':300})['layout'],'stack')
        self.assertEqual(make_plan({'width':30,'pt':20,'dpi':2400})['layout'],'manual')


class LocalService(unittest.TestCase):
    def test_service_is_read_only_and_exposes_the_source_of_rules(self):
        service = server.ThreadingHTTPServer(('127.0.0.1',0),server.Web)
        task = Thread(target=service.serve_forever, kwargs={'poll_interval':0.01}, daemon=True)
        task.start()
        try:
            with patch.object(server,'POLICY',server.PolicyCache()), \
                 patch.object(server,'resolve',return_value=server.resolve(lambda:None)):
                client = HTTPConnection('127.0.0.1', service.server_port, timeout=3)
                for path in ['/', '/app.mjs', '/api/rules', '/health']:
                    client.request('GET',path)
                    response = client.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertIn("connect-src 'self'",response.headers['Content-Security-Policy'])
                    body = response.read()
                    if path == '/api/rules':
                        self.assertEqual(json.loads(body)['source']['mode'], 'bundled')
                        self.assertEqual(json.loads(body)['plans']['column']['layout'], 'stack')
                client.request('POST','/api/rules',body=b'')
                self.assertEqual(client.getresponse().status,405)
                client.close()
        finally:
            service.shutdown()
            service.server_close()
            task.join(timeout=2)


if __name__ == '__main__':
    unittest.main()
