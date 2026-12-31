#!/usr/bin/env python3
"""App Store signing for the cloud build, through the App Store Connect API (no Mac, no registered iPhone).

  asc-sign.py setup  <workdir>   makes a distribution certificate + App Store profile, prints shell variables
  asc-sign.py cleanup <cert_id> <profile_id>   revokes/deletes them again after the upload
  asc-sign.py testers <build_number>   waits for Apple to finish processing the upload, then adds it to every
                                       internal TestFlight group (so testers get it without anyone clicking)

Apps already uploaded keep working after the certificate is revoked: Apple re-signs App Store and TestFlight
builds itself. Revoking keeps the account under Apple's limit of distribution certificates.
Needs: KEY_ID, ISSUER, KEY_PATH (the .p8 file), BUNDLE_ID in the environment.
"""
import base64, json, os, subprocess, sys, time, urllib.request, urllib.error
import jwt  # pyjwt[crypto]

API = 'https://api.appstoreconnect.apple.com/v1'


def token():
    key = open(os.environ['KEY_PATH']).read()
    now = int(time.time())
    return jwt.encode({'iss': os.environ['ISSUER'], 'iat': now, 'exp': now + 900, 'aud': 'appstoreconnect-v1'},
                      key, algorithm='ES256', headers={'kid': os.environ['KEY_ID'], 'typ': 'JWT'})


def call(method, path, body=None, ok=(200, 201, 204)):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            data = r.read()
            return json.loads(data) if data else {}
    except urllib.error.HTTPError as e:
        text = e.read().decode(errors='replace')
        if e.code in ok:
            return {}
        raise SystemExit(f'App Store Connect API {method} {path} failed ({e.code}): {text}')


def run(*cmd):
    subprocess.run(cmd, check=True)


def setup(work):
    bundle = os.environ['BUNDLE_ID']
    found = call('GET', f'/bundleIds?filter[identifier]={bundle}&limit=200')['data']
    found = [b for b in found if b['attributes']['identifier'] == bundle]
    if not found:
        raise SystemExit(f'The app ID {bundle} is not registered. Do step 1 of mobile/APP-STORE.md.')
    bid = found[0]['id']
    # Make sure the app ID has the two permissions the app uses (already there if ticked in step 1).
    have = {c['attributes']['capabilityType'] for c in call('GET', f'/bundleIds/{bid}/bundleIdCapabilities')['data']}
    for cap in ('PUSH_NOTIFICATIONS', 'APPLE_ID_AUTH'):
        if cap not in have:
            attrs = {'capabilityType': cap}
            if cap == 'APPLE_ID_AUTH':
                attrs['settings'] = [{'key': 'APPLE_ID_AUTH_APP_CONSENT', 'options': [{'key': 'PRIMARY_APP_CONSENT'}]}]
            call('POST', '/bundleIdCapabilities', {'data': {'type': 'bundleIdCapabilities', 'attributes': attrs,
                 'relationships': {'bundleId': {'data': {'type': 'bundleIds', 'id': bid}}}}})

    key, csr, cer = (os.path.join(work, n) for n in ('dist.key', 'dist.csr', 'dist.cer'))
    run('openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr,
        '-subj', '/CN=NextMatch CI/O=NextMatch/C=US')
    csr_text = open(csr).read()
    cert = call('POST', '/certificates', {'data': {'type': 'certificates',
                'attributes': {'certificateType': 'DISTRIBUTION', 'csrContent': csr_text}}})['data']
    open(cer, 'wb').write(base64.b64decode(cert['attributes']['certificateContent']))

    def profile(bundle_ref, name):
        prof = call('POST', '/profiles', {'data': {'type': 'profiles',
                    'attributes': {'name': name, 'profileType': 'IOS_APP_STORE'},
                    'relationships': {'bundleId': {'data': {'type': 'bundleIds', 'id': bundle_ref}},
                                      'certificates': {'data': [{'type': 'certificates', 'id': cert['id']}]}}}})['data']
        content = base64.b64decode(prof['attributes']['profileContent'])
        home = os.path.expanduser('~')
        for d in ('Library/MobileDevice/Provisioning Profiles', 'Library/Developer/Xcode/UserData/Provisioning Profiles'):
            os.makedirs(os.path.join(home, d), exist_ok=True)
            open(os.path.join(home, d, prof['attributes']['uuid'] + '.mobileprovision'), 'wb').write(content)
        return prof['id']

    stamp = int(time.time())
    name = f'NextMatch CI {stamp}'
    pid = profile(bid, name)
    # The home and lock screen widget is its own small app inside the app, with its own ID and profile.
    wbundle = bundle + '.widget'
    wfound = [b for b in call('GET', f'/bundleIds?filter[identifier]={wbundle}&limit=200')['data'] if b['attributes']['identifier'] == wbundle]
    wbid = wfound[0]['id'] if wfound else call('POST', '/bundleIds', {'data': {'type': 'bundleIds',
            'attributes': {'identifier': wbundle, 'name': 'NextMatch Widget', 'platform': 'IOS'}}})['data']['id']
    wname = f'NextMatch Widget CI {stamp}'
    wpid = profile(wbid, wname)
    print(f'CERT_ID={cert["id"]}\nPROFILE_ID={pid}\nPROFILE_NAME="{name}"\nWPROFILE_ID={wpid}\nWPROFILE_NAME="{wname}"\nKEY_FILE={key}\nCER_FILE={cer}')


def testers(number):
    bundle = os.environ['BUNDLE_ID']
    apps = [a for a in call('GET', f'/apps?filter[bundleId]={bundle}')['data'] if a['attributes']['bundleId'] == bundle]
    if not apps:
        raise SystemExit(f'No app with bundle ID {bundle} in App Store Connect yet.')
    app = apps[0]['id']
    build = None
    for _ in range(50):  # up to 25 minutes
        found = call('GET', f'/builds?filter[app]={app}&filter[version]={number}&limit=5')['data']
        if found:
            build = found[0]
            state = build['attributes'].get('processingState')
            print('Build', number, 'is', state, flush=True)
            if state == 'VALID':
                break
            if state in ('FAILED', 'INVALID'):
                raise SystemExit(f'Apple rejected build {number} while processing it ({state}). Check the email from App Store Connect.')
        else:
            print('Waiting for Apple to list build', number, flush=True)
        time.sleep(30)
    else:
        print('Apple is still processing the build; it will show in TestFlight when done.')
        return
    groups = call('GET', f'/apps/{app}/betaGroups?limit=50')['data']
    internal = [g for g in groups if g['attributes'].get('isInternalGroup')]
    for g in internal:
        call('POST', f"/betaGroups/{g['id']}/relationships/builds", {'data': [{'type': 'builds', 'id': build['id']}]}, ok=(200, 201, 204, 409, 422))
        print('Added to TestFlight group:', g['attributes'].get('name'), flush=True)
    if not internal:
        print('No internal TestFlight group yet. Make one in App Store Connect > TestFlight > Internal Testing.')


def cleanup(cert_id, *profile_ids):
    for profile_id in profile_ids:
        if profile_id:
            call('DELETE', f'/profiles/{profile_id}', ok=(204, 404))
    if cert_id:
        call('DELETE', f'/certificates/{cert_id}', ok=(204, 404))


if __name__ == '__main__':
    if sys.argv[1] == 'setup':
        setup(sys.argv[2])
    elif sys.argv[1] == 'testers':
        testers(sys.argv[2])
    else:
        cleanup(*sys.argv[2:])
