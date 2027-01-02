#!/usr/bin/env python3
"""Prints the newest TestFlight crash reports (the ones testers sent with "Share" after a crash),
so a crash can be traced to the line of code. Needs KEY_ID, ISSUER, KEY_PATH, BUNDLE_ID."""
import os, sys, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
import importlib.util
spec = importlib.util.spec_from_file_location('asc', os.path.join(os.path.dirname(__file__), 'asc-sign.py'))
asc = importlib.util.module_from_spec(spec); spec.loader.exec_module(asc)

app = asc.call('GET', f"/apps?filter[bundleId]={os.environ['BUNDLE_ID']}")['data'][0]['id']
subs = asc.call('GET', f'/apps/{app}/betaFeedbackCrashSubmissions?limit=5&sort=-createdDate').get('data', [])
if not subs:
    print('No crash reports sent from TestFlight yet (the tester taps Share after a crash).')
for s in subs:
    a = s['attributes']
    print('=' * 80); print(a.get('createdDate'), a.get('deviceModel'), a.get('osVersion'), 'build', a.get('buildBundleId'), a.get('comment') or '')
    try:
        log = asc.call('GET', f"/betaFeedbackCrashSubmissions/{s['id']}/crashLog")['data']['attributes'].get('logText', '')
    except SystemExit as e:
        print('no log:', e); continue
    # The useful part: exception type/reason and the crashed thread's frames.
    lines = log.splitlines()
    keep = [l for l in lines if any(k in l for k in ('Exception', 'Termination', 'reason', 'Crashed', 'Application Specific', 'NMVoice', 'App ', 'AVF', 'Speech', 'libswift'))]
    print('\n'.join(keep[:80]))
    i = next((n for n, l in enumerate(lines) if 'Crashed' in l), None)
    if i is not None: print('\n'.join(lines[i:i + 40]))
