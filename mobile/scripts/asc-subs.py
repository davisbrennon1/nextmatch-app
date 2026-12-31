#!/usr/bin/env python3
"""Sets up the NextMatch plans (App Store subscriptions) and makes organizer codes, through the App Store Connect API.

Run by .github/workflows/appstore-plans.yml ("Set up plans and codes" on the Actions tab). Safe to run again: each
run makes App Store Connect match what's below and only adds what's missing.

  python3 asc-subs.py setup        the plans, prices, free week, review picture, renewal messages to the server
  python3 asc-subs.py codes 25     25 one-time organizer codes (3 months free, then the organizer price), as codes.csv

Needs in the environment: KEY_ID, ISSUER, KEY_PATH (the .p8 file), BUNDLE_ID.
The plans can only be sold once the Paid Apps agreement, bank account and tax forms are done in App Store Connect
(Business), and the first time they go to Apple together with an app version (tick them on the version page).
"""
import datetime, hashlib, importlib.util, os, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('asc_listing', os.path.join(HERE, 'asc-listing.py'))
L = importlib.util.module_from_spec(spec); spec.loader.exec_module(L)
call, step, ApiError, problems = L.call, L.step, L.ApiError, L.problems
ROOT = L.ROOT
TERRITORY = 'USA'
NOTIFY_URL = 'https://us-central1-nextmatch-9a6eb.cloudfunctions.net/appStoreNotify'
GROUP = 'NextMatch plans'
# Keep in step with PRODUCT in public/app.js and PRODUCTS in functions/iap.js.
PLANS = [
    {'productId': 'com.nextmatch.sports.scout.monthly', 'name': 'Scout', 'price': '19.99', 'level': 1, 'trial': None,
     'desc': 'Scout reports, watch list and messages', 'note': 'Scout plan: scout reports on every player, a private watch list and messages to any player.'},
    {'productId': 'com.nextmatch.sports.player.monthly', 'name': 'Player', 'price': '11.99', 'level': 2, 'trial': 'ONE_WEEK',
     'desc': 'Play games, earn points, teams and messages', 'note': 'Player plan: post and join games, challenges, teams, posts and messages. New subscribers get 1 week free.'},
    {'productId': 'com.nextmatch.sports.organizer.monthly', 'name': 'Organizer', 'price': '5.99', 'level': 3, 'trial': None,
     'desc': 'Player plan at half price for organizers', 'note': 'Organizer plan: the player plan at half price, only for people who run games and tournaments. Given out by the owner as one-time offer codes (3 months free); not shown in the app\'s plan list. Keeping it needs 8 organized games a month.'},
]
ORGANIZER = 'com.nextmatch.sports.organizer.monthly'
CODE_NAME = 'Organizer 3 months free'


def data(r):
    return r.get('data') or []


def all_pages(path):
    out, url = [], path
    while url:
        r = call('GET', url)
        out += data(r)
        url = (r.get('links') or {}).get('next')
    return out


def rel(kind, id):
    return {'data': {'type': kind, 'id': id}}


@step('Subscription group')
def group(app):
    groups = [g for g in all_pages(f"/apps/{app['id']}/subscriptionGroups") if g['attributes']['referenceName'] == GROUP]
    g = groups[0] if groups else call('POST', '/subscriptionGroups', {'data': {'type': 'subscriptionGroups', 'attributes': {'referenceName': GROUP},
                                                                              'relationships': {'app': rel('apps', app['id'])}}})['data']
    locs = data(call('GET', f"/subscriptionGroups/{g['id']}/subscriptionGroupLocalizations"))
    if not any(x['attributes']['locale'] == L.LOCALE for x in locs):
        call('POST', '/subscriptionGroupLocalizations', {'data': {'type': 'subscriptionGroupLocalizations', 'attributes': {'name': GROUP, 'locale': L.LOCALE},
                                                                  'relationships': {'subscriptionGroup': rel('subscriptionGroups', g['id'])}}})
    print('   Group:', GROUP)
    return g


def find_sub(g, product):
    return next((s for s in all_pages(f"/subscriptionGroups/{g['id']}/subscriptions") if s['attributes']['productId'] == product), None)


def price_point(sub_id, price):
    for p in all_pages(f'/subscriptions/{sub_id}/pricePoints?filter[territory]={TERRITORY}&limit=200'):
        if p['attributes'].get('customerPrice') == price:
            return p['id']
    raise ApiError(f'No ${price} price point found')


def plan(g, p):
    @step(f"Plan: {p['name']} ${p['price']}/month")
    def run():
        s = find_sub(g, p['productId'])
        attrs = {'name': p['name'], 'subscriptionPeriod': 'ONE_MONTH', 'familySharable': False, 'reviewNote': p['note'], 'groupLevel': p['level']}
        if not s:
            s = call('POST', '/subscriptions', {'data': {'type': 'subscriptions', 'attributes': {**attrs, 'productId': p['productId']},
                                                         'relationships': {'group': rel('subscriptionGroups', g['id'])}}})['data']
            print('   Made', p['productId'])
        else:
            try:
                call('PATCH', f"/subscriptions/{s['id']}", {'data': {'type': 'subscriptions', 'id': s['id'], 'attributes': {k: v for k, v in attrs.items() if k != 'subscriptionPeriod'}}})
            except ApiError as e:
                print('   (kept as it is:', e, ')')
            print('   Already there:', p['productId'], '·', s['attributes'].get('state', ''))
        sid = s['id']
        locs = data(call('GET', f'/subscriptions/{sid}/subscriptionLocalizations'))
        loc = next((x for x in locs if x['attributes']['locale'] == L.LOCALE), None)
        if loc:
            call('PATCH', f"/subscriptionLocalizations/{loc['id']}", {'data': {'type': 'subscriptionLocalizations', 'id': loc['id'], 'attributes': {'name': p['name'], 'description': p['desc']}}})
        else:
            call('POST', '/subscriptionLocalizations', {'data': {'type': 'subscriptionLocalizations', 'attributes': {'name': p['name'], 'locale': L.LOCALE, 'description': p['desc']},
                                                                 'relationships': {'subscription': rel('subscriptions', sid)}}})
        # Sold in the United States only (like the app).
        try:
            call('POST', '/subscriptionAvailabilities', {'data': {'type': 'subscriptionAvailabilities', 'attributes': {'availableInNewTerritories': False},
                'relationships': {'subscription': rel('subscriptions', sid), 'availableTerritories': {'data': [{'type': 'territories', 'id': TERRITORY}]}}}})
        except ApiError as e:
            if '409' not in str(e):
                raise
        # Price.
        prices = call('GET', f'/subscriptions/{sid}/prices?include=subscriptionPricePoint&filter[territory]={TERRITORY}')
        now = [x for x in (prices.get('included') or []) if x['type'] == 'subscriptionPricePoints']
        if any(x['attributes'].get('customerPrice') == p['price'] for x in now):
            print('   Price already $' + p['price'])
        else:
            call('POST', '/subscriptionPrices', {'data': {'type': 'subscriptionPrices', 'attributes': {'preserveCurrentPrice': False},
                'relationships': {'subscription': rel('subscriptions', sid), 'subscriptionPricePoint': rel('subscriptionPricePoints', price_point(sid, p['price'])),
                                  'territory': rel('territories', TERRITORY)}}})
            print('   Price set to $' + p['price'])
        # Free week for new subscribers.
        if p['trial']:
            offers = data(call('GET', f'/subscriptions/{sid}/introductoryOffers'))
            if offers:
                print('   Free week already set')
            else:
                call('POST', '/subscriptionIntroductoryOffers', {'data': {'type': 'subscriptionIntroductoryOffers',
                    'attributes': {'duration': p['trial'], 'offerMode': 'FREE_TRIAL', 'numberOfPeriods': 1},
                    'relationships': {'subscription': rel('subscriptions', sid), 'territory': rel('territories', TERRITORY)}}})
                print('   Free week added')
        # The picture Apple's reviewer sees (the plans screen).
        shot = os.path.join(ROOT, 'marketing', 'app-store', 'plans-review.png')
        have = call('GET', f'/subscriptions/{sid}/appStoreReviewScreenshot').get('data')
        if have:
            print('   Review picture already there')
        elif os.path.exists(shot):
            blob = open(shot, 'rb').read()
            up = call('POST', '/subscriptionAppStoreReviewScreenshots', {'data': {'type': 'subscriptionAppStoreReviewScreenshots',
                'attributes': {'fileName': 'plans-review.png', 'fileSize': len(blob)}, 'relationships': {'subscription': rel('subscriptions', sid)}}})['data']
            for op in up['attributes']['uploadOperations']:
                part = blob[op['offset']:op['offset'] + op['length']]
                urllib.request.urlopen(urllib.request.Request(op['url'], data=part, method=op['method'], headers={h['name']: h['value'] for h in op.get('requestHeaders', [])})).read()
            call('PATCH', f"/subscriptionAppStoreReviewScreenshots/{up['id']}", {'data': {'type': 'subscriptionAppStoreReviewScreenshots', 'id': up['id'],
                'attributes': {'uploaded': True, 'sourceFileChecksum': hashlib.md5(blob).hexdigest()}}})
            print('   Review picture uploaded')
        return s
    return run()


@step('Renewal messages to the server')
def notifications(app):
    call('PATCH', f"/apps/{app['id']}", {'data': {'type': 'apps', 'id': app['id'], 'attributes': {
        'subscriptionStatusUrl': NOTIFY_URL, 'subscriptionStatusUrlVersion': 'V2',
        'subscriptionStatusUrlForSandbox': NOTIFY_URL, 'subscriptionStatusUrlVersionForSandbox': 'V2'}}})
    print('   Apple will send renewals, refunds and cancellations to', NOTIFY_URL)


def offer_code(sub):
    codes = [c for c in all_pages(f"/subscriptions/{sub['id']}/offerCodes") if c['attributes']['name'] == CODE_NAME]
    if codes:
        return codes[0]
    ref = '${price1}'
    c = call('POST', '/subscriptionOfferCodes', {
        'data': {'type': 'subscriptionOfferCodes', 'attributes': {
            'name': CODE_NAME, 'customerEligibilities': ['NEW', 'EXISTING', 'EXPIRED'], 'offerEligibility': 'REPLACE_INTRO_OFFERS',
            'duration': 'THREE_MONTHS', 'offerMode': 'FREE_TRIAL', 'numberOfPeriods': 1},
            'relationships': {'subscription': rel('subscriptions', sub['id']), 'prices': {'data': [{'type': 'subscriptionOfferCodePrices', 'id': ref}]}}},
        'included': [{'type': 'subscriptionOfferCodePrices', 'id': ref, 'relationships': {'territory': rel('territories', TERRITORY)}}]})['data']
    print('   Made the offer:', CODE_NAME)
    return c


@step('Organizer codes')
def make_codes(g, n):
    sub = find_sub(g, ORGANIZER)
    if not sub:
        raise ApiError('The organizer plan is not set up yet: run this with "setup" first.')
    code = offer_code(sub)
    expires = (datetime.date.today() + datetime.timedelta(days=180)).isoformat()
    batch = call('POST', '/subscriptionOfferCodeOneTimeUseCodes', {'data': {'type': 'subscriptionOfferCodeOneTimeUseCodes',
        'attributes': {'numberOfCodes': n, 'expirationDate': expires}, 'relationships': {'offerCode': rel('subscriptionOfferCodes', code['id'])}}})['data']
    print(f'   Asked Apple for {n} codes (good until {expires}). Waiting for Apple to make them…', flush=True)
    text = ''
    for _ in range(40):
        try:
            req = urllib.request.Request(f"{L.API}/v1/subscriptionOfferCodeOneTimeUseCodes/{batch['id']}/values", headers={'Authorization': 'Bearer ' + L.token()})
            text = urllib.request.urlopen(req).read().decode()
            if text.strip():
                break
        except Exception:
            pass
        time.sleep(15)
    if not text.strip():
        raise ApiError('Apple hasn\'t finished making the codes yet. Run "codes" again in a few minutes, or download them in App Store Connect → Subscriptions → Organizer → Offer Codes.')
    codes = [line.strip().split(',')[0] for line in text.splitlines() if line.strip() and not line.lower().startswith('code')]
    out = os.path.join(os.environ.get('OUT_DIR', '.'), 'organizer-codes.csv')
    with open(out, 'w') as f:
        f.write('code,redeem link,good until\n')
        for c in codes:
            f.write(f"{c},https://apps.apple.com/redeem?ctx=offercodes&id={os.environ.get('APP_ID', '6852176414')}&code={c},{expires}\n")
    print(f'   {len(codes)} codes saved. Download "organizer-codes" from this run\'s page.')


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else 'setup'
    app = {'id': L.find_app()}
    g = group(app)
    if not g:
        sys.exit(1)
    if what == 'setup':
        for p in PLANS:
            plan(g, p)
        notifications(app)
    elif what == 'codes':
        make_codes(g, max(1, min(int(sys.argv[2]) if len(sys.argv) > 2 else 10, 500)))
    if problems:
        print('\nSome parts need another look:')
        for p in problems:
            print(' -', p)
        sys.exit(1)
    print('\nAll done.')


if __name__ == '__main__':
    main()
