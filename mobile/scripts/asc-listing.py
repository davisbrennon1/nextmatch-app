#!/usr/bin/env python3
"""Fills in the NextMatch App Store page through the App Store Connect API. It never submits for review.

Run by .github/workflows/appstore-page.yml ("Fill in App Store page" on the Actions tab). Safe to run again:
each run makes the page match this script, mobile/APP-STORE.md (listing text) and marketing/app-store/ (screenshots).

Needs in the environment: KEY_ID, ISSUER, KEY_PATH (the .p8 file), BUNDLE_ID.
Optional (App Review sign-in and contact): REVIEW_EMAIL, REVIEW_PASSWORD, CONTACT_NAME, CONTACT_PHONE, CONTACT_EMAIL.

Not possible through the API, so done by hand once: App Privacy (and the age rating, already done).
"""
import glob, hashlib, json, os, re, sys, time, urllib.request, urllib.error
import jwt  # pyjwt[crypto]

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
API = 'https://api.appstoreconnect.apple.com'
SITE = 'https://nextmatch-9a6eb.web.app'
LOCALE = 'en-US'
problems = []


def token():
    now = int(time.time())
    return jwt.encode({'iss': os.environ['ISSUER'], 'iat': now, 'exp': now + 900, 'aud': 'appstoreconnect-v1'},
                      open(os.environ['KEY_PATH']).read(), algorithm='ES256', headers={'kid': os.environ['KEY_ID'], 'typ': 'JWT'})


class ApiError(Exception):
    pass


def call(method, path, body=None):
    url = path if path.startswith('http') else API + (path if path.startswith('/v') else '/v1' + path)
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            data = r.read()
            return json.loads(data) if data else {}
    except urllib.error.HTTPError as e:
        text = e.read().decode(errors='replace')
        try:
            errs = json.loads(text).get('errors', [])
            text = '; '.join(f"{x.get('title', '')}: {x.get('detail', '')}" for x in errs) or text
        except ValueError:
            pass
        raise ApiError(f'{method} {path} → {e.code}: {text}')


def step(name):
    """Runs one part; a failure is reported at the end without stopping the other parts."""
    def wrap(fn):
        def run(*a):
            print(f'\n== {name}', flush=True)
            try:
                return fn(*a)
            except ApiError as e:
                print('   PROBLEM:', e, flush=True)
                problems.append(f'{name}: {e}')
        return run
    return wrap


def listing():
    """The copy-and-paste text from mobile/APP-STORE.md, so there's one place to change it."""
    md = open(os.path.join(ROOT, 'mobile', 'APP-STORE.md'), encoding='utf-8').read()

    def block(title):
        m = re.search(r'\*\*' + re.escape(title) + r'\*\*.*?\n```\n(.*?)\n```', md, re.S)
        if not m:
            raise SystemExit(f'Could not find "{title}" in mobile/APP-STORE.md')
        return m.group(1).strip()
    return {k: block(t) for k, t in [('subtitle', 'Subtitle'), ('promo', 'Promotional Text'), ('keywords', 'Keywords'),
                                     ('description', 'Description'), ('notes', 'Notes for App Review'), ('whatsNew', "What's New")]}


def find_app():
    bundle = os.environ['BUNDLE_ID']
    apps = [a for a in call('GET', f'/apps?filter[bundleId]={bundle}')['data'] if a['attributes']['bundleId'] == bundle]
    if not apps:
        raise SystemExit(f'No app with bundle ID {bundle} in App Store Connect.')
    return apps[0]['id']


@step('Content rights')
def content_rights(app):
    call('PATCH', f'/apps/{app}', {'data': {'type': 'apps', 'id': app, 'attributes': {'contentRightsDeclaration': 'USES_THIRD_PARTY_CONTENT'}}})
    print('   Set: the app shows content made by its users, with permission.')


def editable_app_info(app):
    infos = call('GET', f'/apps/{app}/appInfos')['data']
    for i in infos:
        st = i['attributes'].get('state') or i['attributes'].get('appStoreState') or ''
        if st not in ('READY_FOR_DISTRIBUTION', 'READY_FOR_SALE', 'REPLACED_WITH_NEW_INFO'):
            return i['id']
    return infos[0]['id']


@step('Category, subtitle and privacy policy link')
def app_info(app, text):
    info = editable_app_info(app)
    call('PATCH', f'/appInfos/{info}', {'data': {'type': 'appInfos', 'id': info, 'relationships': {
        'primaryCategory': {'data': {'type': 'appCategories', 'id': 'SPORTS'}},
        'secondaryCategory': {'data': {'type': 'appCategories', 'id': 'SOCIAL_NETWORKING'}}}}})
    print('   Category: Sports, then Social Networking.')
    locs = call('GET', f'/appInfos/{info}/appInfoLocalizations')['data']
    loc = next((l for l in locs if l['attributes']['locale'] == LOCALE), locs[0] if locs else None)
    attrs = {'subtitle': text['subtitle'], 'privacyPolicyUrl': SITE + '/privacy.html'}
    if loc:
        call('PATCH', f"/appInfoLocalizations/{loc['id']}", {'data': {'type': 'appInfoLocalizations', 'id': loc['id'], 'attributes': attrs}})
    else:
        call('POST', '/appInfoLocalizations', {'data': {'type': 'appInfoLocalizations', 'attributes': {'locale': LOCALE, 'name': 'NextMatch', **attrs},
             'relationships': {'appInfo': {'data': {'type': 'appInfos', 'id': info}}}}})
    print('   Subtitle and privacy policy link saved.')


@step('Price: free')
def price(app):
    points = call('GET', f'/apps/{app}/appPricePoints?filter[territory]=USA&limit=200')['data']
    free = next((p for p in points if float(p['attributes'].get('customerPrice') or 0) == 0), None)
    if not free:
        raise ApiError('no free price point found')
    call('POST', '/appPriceSchedules', {
        'data': {'type': 'appPriceSchedules', 'relationships': {
            'app': {'data': {'type': 'apps', 'id': app}},
            'baseTerritory': {'data': {'type': 'territories', 'id': 'USA'}},
            'manualPrices': {'data': [{'type': 'appPrices', 'id': '${price}'}]}}},
        'included': [{'type': 'appPrices', 'id': '${price}', 'attributes': {'startDate': None},
                      'relationships': {'appPricePoint': {'data': {'type': 'appPricePoints', 'id': free['id']}}}}]})
    print('   Price: Free.')


@step('Where it is sold: United States')
def availability(app):
    try:
        have = call('GET', f'/apps/{app}/appAvailabilityV2').get('data')
    except ApiError:
        have = None
    if have:
        print('   Already set (change countries in App Store Connect → Pricing and Availability if you like).')
        return
    # Apple wants every country listed, each on or off: only the United States is on.
    terr = [t['id'] for t in call('GET', '/territories?limit=200')['data']]
    ref = lambda t: '${' + t + '}'
    call('POST', '/v2/appAvailabilities', {
        'data': {'type': 'appAvailabilities', 'attributes': {'availableInNewTerritories': False}, 'relationships': {
            'app': {'data': {'type': 'apps', 'id': app}},
            'territoryAvailabilities': {'data': [{'type': 'territoryAvailabilities', 'id': ref(t)} for t in terr]}}},
        'included': [{'type': 'territoryAvailabilities', 'id': ref(t), 'attributes': {'available': t == 'USA'},
                      'relationships': {'territory': {'data': {'type': 'territories', 'id': t}}}} for t in terr]})
    print('   Sold in: United States.')


def editable_version(app):
    vs = call('GET', f'/apps/{app}/appStoreVersions?filter[platform]=IOS&limit=20')['data']
    open_states = ('PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY')
    v = next((v for v in vs if (v['attributes'].get('appStoreState') or v['attributes'].get('appVersionState')) in open_states
              or v['attributes'].get('appVersionState') in ('PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY')), None)
    if not v:
        # Nothing open: make the version the app is built as (MARKETING_VERSION in the Xcode project), e.g. 1.1.
        import re, pathlib
        proj = pathlib.Path(__file__).resolve().parents[1] / 'ios/App/App.xcodeproj/project.pbxproj'
        want = re.search(r'MARKETING_VERSION = ([0-9.]+);', proj.read_text()).group(1)
        if any(x['attributes'].get('versionString') == want for x in vs):
            states = ', '.join(f"{x['attributes'].get('versionString')} ({x['attributes'].get('appStoreState')})" for x in vs)
            raise SystemExit(f'Version {want} is not open for editing. Versions: {states}. Raise MARKETING_VERSION for the next update.')
        v = call('POST', '/appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': want},
                                                         'relationships': {'app': {'data': {'type': 'apps', 'id': app}}}}})['data']
        print(f'   Made version {want} in App Store Connect.')
    print(f"Version {v['attributes']['versionString']} ({v['attributes'].get('appStoreState')})")
    return v['id']


@step('Copyright and "Manually release this version"')
def version_settings(ver):
    call('PATCH', f'/appStoreVersions/{ver}', {'data': {'type': 'appStoreVersions', 'id': ver, 'attributes': {
        'copyright': time.strftime('%Y') + ' NextMatch Sports', 'releaseType': 'MANUAL'}}})
    print('   Release: manual. After Apple approves it, nothing goes live until you tap Release.')


@step('Newest build')
def build(app, ver):
    bs = call('GET', f'/builds?filter[app]={app}&filter[processingState]=VALID&filter[expired]=false&sort=-uploadedDate&limit=1')['data']
    if not bs:
        raise ApiError('no finished build yet; run the iPhone app workflow first')
    b = bs[0]
    call('PATCH', f'/appStoreVersions/{ver}/relationships/build', {'data': {'type': 'builds', 'id': b['id']}})
    print(f"   Build {b['attributes']['version']} chosen.")


def version_localization(ver):
    locs = call('GET', f'/appStoreVersions/{ver}/appStoreVersionLocalizations')['data']
    loc = next((l for l in locs if l['attributes']['locale'] == LOCALE), None)
    if loc:
        return loc['id']
    return call('POST', '/appStoreVersionLocalizations', {'data': {'type': 'appStoreVersionLocalizations', 'attributes': {'locale': LOCALE},
                'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': ver}}}}})['data']['id']


@step("Description, promotional text, keywords, support link, What's New")
def texts(loc, text):
    call('PATCH', f'/appStoreVersionLocalizations/{loc}', {'data': {'type': 'appStoreVersionLocalizations', 'id': loc, 'attributes': {
        'description': text['description'], 'promotionalText': text['promo'], 'keywords': text['keywords'], 'supportUrl': SITE}}})
    print('   Saved.')
    # "What's New" only exists once the app has a version in the store (Apple refuses it on the first one).
    try:
        call('PATCH', f'/appStoreVersionLocalizations/{loc}', {'data': {'type': 'appStoreVersionLocalizations', 'id': loc, 'attributes': {
            'whatsNew': text['whatsNew']}}})
        print("   What's New saved.")
    except ApiError as e:
        print(f"   What's New skipped ({e}).")


@step('Screenshots (iPhone 6.9-inch)')
def screenshots(loc):
    files = sorted(glob.glob(os.path.join(ROOT, 'marketing', 'app-store', '*.png')))
    if not files:
        raise ApiError('no pictures in marketing/app-store')
    sets = call('GET', f'/appStoreVersionLocalizations/{loc}/appScreenshotSets')['data']
    s = next((x for x in sets if x['attributes']['screenshotDisplayType'] == 'APP_IPHONE_67'), None)
    if not s:
        s = call('POST', '/appScreenshotSets', {'data': {'type': 'appScreenshotSets', 'attributes': {'screenshotDisplayType': 'APP_IPHONE_67'},
                 'relationships': {'appStoreVersionLocalization': {'data': {'type': 'appStoreVersionLocalizations', 'id': loc}}}}})['data']
    for old in call('GET', f"/appScreenshotSets/{s['id']}/appScreenshots")['data']:
        call('DELETE', f"/appScreenshots/{old['id']}")
    ids = []
    for f in files:
        data = open(f, 'rb').read()
        shot = call('POST', '/appScreenshots', {'data': {'type': 'appScreenshots', 'attributes': {'fileName': os.path.basename(f), 'fileSize': len(data)},
                    'relationships': {'appScreenshotSet': {'data': {'type': 'appScreenshotSets', 'id': s['id']}}}}})['data']
        for op in shot['attributes']['uploadOperations']:
            part = data[op['offset']:op['offset'] + op['length']]
            req = urllib.request.Request(op['url'], data=part, method=op['method'], headers={h['name']: h['value'] for h in op.get('requestHeaders', [])})
            urllib.request.urlopen(req).read()
        call('PATCH', f"/appScreenshots/{shot['id']}", {'data': {'type': 'appScreenshots', 'id': shot['id'], 'attributes': {
            'uploaded': True, 'sourceFileChecksum': hashlib.md5(data).hexdigest()}}})
        ids.append(shot['id'])
        print('   Uploaded', os.path.basename(f), flush=True)
    call('PATCH', f"/appScreenshotSets/{s['id']}/relationships/appScreenshots", {'data': [{'type': 'appScreenshots', 'id': i} for i in ids]})
    print('   In order 1 to', len(ids))


@step('App Review sign-in and notes')
def review(ver, text):
    env = {k: os.environ.get(k, '').strip() for k in ('REVIEW_EMAIL', 'REVIEW_PASSWORD', 'CONTACT_NAME', 'CONTACT_PHONE', 'CONTACT_EMAIL')}
    name = env['CONTACT_NAME'].split(None, 1) + ['', '']
    attrs = {'notes': text['notes']}
    if env['REVIEW_EMAIL'] and env['REVIEW_PASSWORD']:
        attrs.update(demoAccountRequired=True, demoAccountName=env['REVIEW_EMAIL'], demoAccountPassword=env['REVIEW_PASSWORD'])
    else:
        problems.append('App Review: the REVIEW_EMAIL / REVIEW_PASSWORD secrets are missing, so the test account isn\'t filled in yet.')
    if env['CONTACT_NAME']:
        attrs.update(contactFirstName=name[0], contactLastName=name[1] or name[0])
    if env['CONTACT_PHONE']:
        attrs['contactPhone'] = env['CONTACT_PHONE']
    if env['CONTACT_EMAIL']:
        attrs['contactEmail'] = env['CONTACT_EMAIL']
    if not (env['CONTACT_NAME'] and env['CONTACT_PHONE'] and env['CONTACT_EMAIL']):
        problems.append('App Review: the CONTACT_NAME / CONTACT_PHONE / CONTACT_EMAIL secrets are missing, so Apple has no contact yet.')
    try:
        have = call('GET', f'/appStoreVersions/{ver}/appStoreReviewDetail').get('data')
    except ApiError:
        have = None
    if have:
        call('PATCH', f"/appStoreReviewDetails/{have['id']}", {'data': {'type': 'appStoreReviewDetails', 'id': have['id'], 'attributes': attrs}})
    else:
        call('POST', '/appStoreReviewDetails', {'data': {'type': 'appStoreReviewDetails', 'attributes': attrs,
             'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': ver}}}}})
    print('   Saved' + (' (with the test account).' if 'demoAccountName' in attrs else ' (notes only).'))


def main():
    text = listing()
    app = find_app()
    content_rights(app)
    app_info(app, text)
    price(app)
    availability(app)
    ver = editable_version(app)
    version_settings(ver)
    build(app, ver)
    loc = version_localization(ver)
    texts(loc, text)
    screenshots(loc)
    review(ver, text)
    print('\nNot submitted for review. That stays a button you press in App Store Connect.')
    print('Still by hand, once: App Privacy (App Store Connect → App Privacy).')
    if problems:
        print('\nNeeds attention:')
        for p in problems:
            print(' -', p)
        sys.exit(1)
    print('\nAll done.')


if __name__ == '__main__':
    main()
