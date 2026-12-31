#!/usr/bin/env python3
"""Sets up Apple Wallet passes (Actions tab → "Set up Apple Wallet" → Run workflow).

1. Makes the Pass Type ID pass.com.nextmatch.sports in your Apple Developer account (if it isn't there yet).
2. Makes a Pass Type ID certificate for it (a new private key made here, never shown anywhere).
3. Saves the certificate and key in the database document private/wallet, which only the server can read.
   The server signs every player card and golden ticket with it.
Run it again about once a year: Apple's certificate lasts 12 months (the run says when it ends).
Needs: KEY_ID, ISSUER, KEY_PATH (App Store Connect key), TEAM_ID, SA_KEY (Firebase service account JSON), PROJECT.
"""
import base64, json, os, subprocess, sys, time, urllib.request, urllib.error, urllib.parse
import jwt  # pyjwt[crypto]

API = 'https://api.appstoreconnect.apple.com/v1'
PASS_ID = os.environ.get('PASS_ID', 'pass.com.nextmatch.sports')


def token():
    now = int(time.time())
    return jwt.encode({'iss': os.environ['ISSUER'], 'iat': now, 'exp': now + 900, 'aud': 'appstoreconnect-v1'},
                      open(os.environ['KEY_PATH']).read(), algorithm='ES256', headers={'kid': os.environ['KEY_ID'], 'typ': 'JWT'})


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            d = r.read(); return r.status, (json.loads(d) if d else {})
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors='replace')


def manual(why):
    print(f'\n{why}\n')
    print('Do this once in your Apple Developer account, then run this workflow again:')
    print('  1. Go to developer.apple.com → Account → Certificates, Identifiers & Profiles → Identifiers.')
    print('  2. Click the blue + → pick "Pass Type IDs" → Continue.')
    print(f'  3. Description: NextMatch player card. Identifier: {PASS_ID}. Click Continue, then Register.')
    sys.exit(1)


def pass_type_id():
    st, r = call('GET', '/passTypeIds?filter[identifier]=' + urllib.parse.quote(PASS_ID))
    if st == 200 and r.get('data'):
        print(f'== Pass Type ID {PASS_ID} is there'); return r['data'][0]['id']
    if st == 200:
        st, r = call('POST', '/passTypeIds', {'data': {'type': 'passTypeIds', 'attributes': {'identifier': PASS_ID, 'name': 'NextMatch player card'}}})
        if st in (200, 201):
            print(f'== Made Pass Type ID {PASS_ID}'); return r['data']['id']
    manual(f'Apple did not let this key make the Pass Type ID ({st}): {str(r)[:300]}')


def google_token(sa):
    now = int(time.time())
    a = jwt.encode({'iss': sa['client_email'], 'scope': 'https://www.googleapis.com/auth/datastore', 'aud': 'https://oauth2.googleapis.com/token', 'iat': now, 'exp': now + 3600},
                   sa['private_key'], algorithm='RS256')
    data = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion': a}).encode()
    with urllib.request.urlopen(urllib.request.Request('https://oauth2.googleapis.com/token', data=data)) as r:
        return json.loads(r.read())['access_token']


def main():
    work = os.environ.get('RUNNER_TEMP', '/tmp') + '/wallet'
    os.makedirs(work, exist_ok=True)
    pid = pass_type_id()
    key, csr = f'{work}/pass.key', f'{work}/pass.csr'
    subprocess.run(['openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr, '-subj', '/CN=NextMatch Wallet/O=NextMatch Sports/C=US'], check=True, capture_output=True)
    csr_text = open(csr).read()
    body = {'data': {'type': 'certificates', 'attributes': {'certificateType': 'PASS_TYPE_ID', 'csrContent': csr_text},
                     'relationships': {'passTypeId': {'data': {'type': 'passTypeIds', 'id': pid}}}}}
    st, r = call('POST', '/certificates', body)
    if st not in (200, 201):
        manual(f'Apple did not make the Pass Type ID certificate ({st}): {str(r)[:400]}')
    der = base64.b64decode(r['data']['attributes']['certificateContent'])
    cert_pem = '-----BEGIN CERTIFICATE-----\n' + '\n'.join(base64.b64encode(der).decode()[i:i + 64] for i in range(0, len(base64.b64encode(der)), 64)) + '\n-----END CERTIFICATE-----\n'
    ends = r['data']['attributes'].get('expirationDate', '')
    print(f'== Made the Wallet certificate (ends {ends[:10] or "in about a year"})')

    sa = json.loads(os.environ['SA_KEY']); project = os.environ.get('PROJECT') or sa['project_id']
    fields = {'passTypeId': PASS_ID, 'teamId': os.environ['TEAM_ID'], 'certPem': cert_pem, 'keyPem': open(key).read(), 'certId': r['data']['id'], 'ends': ends}
    doc = {'fields': {k: {'stringValue': v} for k, v in fields.items()}}
    url = f'https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents/private/wallet'
    req = urllib.request.Request(url, method='PATCH', data=json.dumps(doc).encode(), headers={'Authorization': 'Bearer ' + google_token(sa), 'Content-Type': 'application/json'})
    try:
        urllib.request.urlopen(req).read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f'Could not save the certificate in the database ({e.code}): {e.read().decode(errors="replace")[:300]}')
    os.remove(key)
    print('== Saved it for the server (only the server can read it)')
    print('\nAll done. Players can now tap "Add to Apple Wallet" on their profile.')


if __name__ == '__main__':
    main()
