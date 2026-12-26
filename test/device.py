"""Drives the installed app on an emulator through adb, the way a person would, and records what happened."""
import subprocess, time, re, sys, os, html, zipfile, glob
import xml.etree.ElementTree as ET
PK = 'app.familymoney'; OUT = 'out'; os.makedirs(OUT, exist_ok=True); n = 0; fails = []
def run(*a, t=60, raw=False):
    try: r = subprocess.run(['adb', *a], capture_output=True, timeout=t)
    except subprocess.TimeoutExpired: return b'' if raw else ''
    return r.stdout if raw else (r.stdout + r.stderr).decode('utf-8', 'replace')
def sh(c, t=60): return run('shell', c, t=t)
def say(ok, name, info=''):
    line = ('OK   ' if ok else 'FAIL ') + name + ('' if ok else '  | ' + str(info).replace('\n', ' ')[:600]); print(line, flush=True); open(OUT + '/summary.txt', 'a').write(line + '\n')
    if not ok: fails.append(name)
    return ok
def shot(name):
    global n; n += 1; b = run('exec-out', 'screencap', '-p', raw=True); open(f'{OUT}/{n:02d}-{name}.png', 'wb').write(b)
def nodes():
    for _ in range(4):
        sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml'); x = run('exec-out', 'cat', '/sdcard/u.xml', raw=True).decode('utf-8', 'replace')
        try: root = ET.fromstring(x)
        except ET.ParseError: time.sleep(1); continue
        out = []
        for e in root.iter('node'):
            b = list(map(int, re.findall(r'-?\d+', e.get('bounds', '')))); a = e.attrib
            if len(b) == 4 and b[2] > b[0] and b[3] > b[1]: out.append({'t': a.get('text', ''), 'd': a.get('content-desc', ''), 'id': a.get('resource-id', '').split('/')[-1], 'c': a.get('class', ''), 'b': b, 'pk': a.get('package', '')})
        return out
    return []
def match(q, ns, exact):
    q0 = q.lower(); ids = q.startswith('#')
    hit = [x for x in ns if (x['id'] == q[1:] if ids else (q0 in (x['t'].lower(), x['d'].lower()) if exact else q0 in (x['t'] + ' ' + x['d']).lower()))]
    return min(hit, key=lambda x: (x['b'][2] - x['b'][0]) * (x['b'][3] - x['b'][1])) if hit else None
def find(q, tries=6, exact=False, scroll=False):
    for i in range(tries):
        h = match(q, nodes(), True) or (None if exact else match(q, nodes(), False))
        if h: return h
        if scroll: sh('input swipe 540 1500 540 900 300')
        time.sleep(1)
def tap(q, **k):
    h = find(q, **k)
    if not h: say(False, 'find ' + q, ' / '.join((x['t'] or x['d']) for x in nodes() if x['t'] or x['d'])); return False
    b = h['b']; sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(1.2); return True
def kb(): return 'mInputShown=true' in sh('dumpsys input_method | grep mInputShown')
def hide():
    if kb(): sh('input keyevent 4'); time.sleep(1)
def fill(q, v):
    if tap(q): sh("input text '%s'" % v.replace(' ', '%s')); time.sleep(.6)
def text(): return ' | '.join((x['t'] or x['d']) for x in nodes() if x['t'] or x['d'])
def top():
    return sh("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | head -1").strip()
def start(*x): sh(f'am start -W -n {PK}/.MainActivity ' + ' '.join(x)); time.sleep(4)
def crash(where):
    l = run('logcat', '-d', '-v', 'brief', t=90); f = [x for x in l.splitlines() if 'FATAL EXCEPTION' in x or ('AndroidRuntime' in x and x.startswith('E'))]
    mine = [x for x in f if True]; return say(not any(PK in x for x in l.splitlines() if 'E/AndroidRuntime' in x), 'no crash: ' + where, '\n'.join(mine[:14]))

api = sh('getprop ro.build.version.sdk').strip(); print('Android API', api, sh('dumpsys package com.google.android.webview | grep versionName | head -1').strip(), sh('dumpsys webviewupdate | grep -i current').strip())
for s in ('window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'): sh(f'settings put global {s} 0')
print(run('install', '-r', 'FamilyMoney.apk', t=180).strip()); run('logcat', '-c'); sh('logcat -G 8M'); say(PK in sh('pm list packages ' + PK), 'installs')
start(); shot('start'); say('New wallet' in text() or find('New wallet', 10) is not None, 'opens to the first screen', text()); crash('first open')
if tap('New wallet'):
    fill('#gname', 'Sam'); shot('setup'); hide(); tap('Create wallet', scroll=True); time.sleep(2); shot('ledger-empty'); say(find('Ledger', 4) is not None, 'creates a wallet', text())
tap('New entry', exact=True); shot('entry-form'); fill('#f_amt', '12+6'); hide(); tap('Food', scroll=False); shot('entry-filled')
tap('Save', exact=True, scroll=True); time.sleep(1.5); shot('ledger-one'); t = text(); say('18' in t and 'Food' in t, 'saves an entry with the calculator', t); crash('first entry')
sh('am force-stop ' + PK); time.sleep(1); start(); t = text(); say('Food' in t and '18' in t, 'entry is still there after closing the app', t); shot('after-restart')
start('--es go i'); time.sleep(1); shot('quick-income'); t = text(); say('New entry' in t and 'Salary' in t, 'widget and shortcut link opens the income form', t)
sh('input keyevent 4'); time.sleep(1.5); hide(); time.sleep(.5); t = text(); say('Ledger' in t and 'Salary' not in t and PK in top(), 'Back closes the form, not the app', t)
for tab in ('Stats', 'Budget', 'Accounts', 'More'): tap(tab, exact=True); shot('tab-' + tab.lower())
say('Backup and export' in text() or find('Backup and export', 3, scroll=True) is not None, 'all tabs open', text())
tap('عربي'); time.sleep(1); shot('arabic'); say('المزيد' in text(), 'Arabic', text()); tap('English')
# export to Excel through Android's own save dialog
tap('Ledger', exact=True); tap('More', exact=True); tap('Backup and export', scroll=True); shot('backup'); tap('Export to Excel'); time.sleep(4); shot('save-dialog'); a = top(); say('documentsui' in a.lower(), 'Android save dialog opens', a)
if tap('SAVE', exact=True): time.sleep(3)
shot('saved'); x = sh('ls /sdcard/Download /sdcard/Documents 2>/dev/null'); m = re.search(r'money-\S+\.xlsx', x); ok = False
if m:
    for d in ('Download', 'Documents'): run('pull', f'/sdcard/{d}/{m.group(0)}', OUT + '/export.xlsx')
    try: ok = 'Food' in zipfile.ZipFile(OUT + '/export.xlsx').read('xl/worksheets/sheet1.xml').decode()
    except Exception as e: x += repr(e)
say(ok, 'Excel file saved and readable', x); crash('export')
sh('input keyevent 4'); time.sleep(1)
# reminders: permission, alarm, notification
if PK not in top(): start()
tap('Ledger', exact=True); tap('More', exact=True); tap('Reminders', scroll=True); tap('#f_daily'); time.sleep(1); shot('select'); tap('On', exact=True); time.sleep(1); shot('reminder-on'); tap('Save', exact=True, scroll=True); time.sleep(2); shot('permission')
if int(api) >= 33: tap('Allow', exact=True)
time.sleep(2); al = sh('dumpsys alarm | grep -A3 ' + PK + ' | head -20'); say(PK in al, 'daily reminder alarm is set', al)
print(run('root').strip()); time.sleep(3); run('wait-for-device'); sh('settings put global auto_time 0'); d = sh('date +%m%d').strip(); y = sh('date +%Y').strip()
sh(f'date {d}2031{y}.00; am broadcast -a android.intent.action.TIME_SET'); time.sleep(6); nt = sh('dumpsys notification --noredact | grep -E "android.title|pkg=' + PK + '" | head -20'); say('Record today' in nt, 'reminder notification appears', nt)
sh('cmd statusbar expand-notifications'); time.sleep(2); shot('notification'); sh('cmd statusbar collapse'); time.sleep(1); crash('reminders')
# receipt photo
start(); tap('Ledger', exact=True); tap('Food'); time.sleep(1); shot('edit'); tap('Add receipt photo', scroll=True); time.sleep(4); shot('photo-chooser'); a = top(); say(PK + '/.MainActivity' not in a, 'photo chooser opens with camera', a + ' :: ' + text()); print('   chooser:', text()[:300])
sh('input keyevent 4'); time.sleep(2); shot('photo-back'); say(PK in top(), 'returns from the chooser', top()); crash('photo chooser')
sh('input keyevent 4'); time.sleep(1)
# PIN
if PK not in top(): start()
tap('Ledger', exact=True); tap('More', exact=True); tap('PIN lock', scroll=True); tap('Set a PIN'); fill('#f_p1', '2468'); fill('#f_p2', '2468'); hide(); tap('Save', exact=True); time.sleep(2)
sh('am force-stop ' + PK); start(); t = text(); say('Enter your PIN' in t and 'Ledger' not in t, 'locked after restart', t); b = run('exec-out', 'screencap', '-p', raw=True); open(OUT + '/locked-screen.png', 'wb').write(b); say(len(b) < 60000, 'screen capture is blocked while a PIN is set', len(b))
for k in '2468': tap(k, exact=True)
time.sleep(2); t = text(); say('Ledger' in t, 'PIN unlocks', t); crash('PIN')
# widget picker, best effort
sh('input keyevent 3'); time.sleep(2); print('   widget:', sh('dumpsys appwidget | grep -i familymoney | head -5').strip()); print('   shortcuts:', len(re.findall(r'ShortcutInfo \{id=[eit],', sh('dumpsys shortcut'))) or sh('dumpsys shortcut ' + PK)[:300])
sh('input swipe 540 1300 540 1300 1500'); time.sleep(2); shot('home-menu')
if find('Widgets', 2): tap('Widgets'); time.sleep(3); [sh('input swipe 540 1900 540 700 250') for _ in range(1)]; h = find('Family Money', 8, scroll=True); shot('widget-list'); say(h is not None, 'widget is offered on the home screen')
l = run('logcat', '-d', '-v', 'time', t=90); keep = [x for x in l.splitlines() if re.search(r'AndroidRuntime|FATAL|familymoney|CONSOLE|cr_', x)]; open(OUT + '/logcat.txt', 'w').write('\n'.join(keep[-1500:]))
c = [x for x in keep if 'CONSOLE' in x]; say(not c, 'no page errors in the log', '\n'.join(c[:6]))
print('\nFAILED:', fails or 'nothing'); open(OUT + '/summary.txt', 'a').write('FAILED: ' + (', '.join(fails) or 'nothing') + '\n')
