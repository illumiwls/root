// 편지 형식 플러그인 화면: 홈 작성창이 [편지 쓰기]로, 쓰기 창(종류·위치·가상·시간·꾸미기·테마), 보낸 편지와 분실, 받는 화면(봉투·편지지), 답장, 수정·공개 막힘
// 플러그인을 넣어 묶고 빈 DB로 띄운 뒤 돌리고, 끝나면 다시 비웁니다: node ui-letter.js   (위치 찾기는 흉내 응답)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { webcrypto: wc } = require('crypto');
const BASE = 'http://127.0.0.1:8787/';
const WORKER = '/home/claude/rp-cf/worker';
const PDIR = path.join(WORKER, 'plugins');
const SHOTS = __dirname + '/shots';
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, cond, extra) => { results.push(!!cond); console.log((cond ? '통과 ' : '실패 ') + name + (!cond && extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 400) : '')); };
const clean = () => { for (const d of fs.readdirSync(PDIR)) if (d !== 'README.md') fs.rmSync(path.join(PDIR, d), { recursive: true, force: true }); };
const b64 = u => Buffer.from(u).toString('base64');
async function call(fn, ...args) { const j = await (await fetch(BASE + 'api', { method: 'POST', body: JSON.stringify({ fn, args }) })).json(); if (!j.ok) throw new Error(j.error); return j.value; }
async function signup(handle, pw) {
  const salt = b64(wc.getRandomValues(new Uint8Array(16)));
  const key = await wc.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const proof = b64(new Uint8Array(await wc.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(salt, 'base64'), iterations: 600000 }, key, 256)));
  return (await call('apiSignup', { handle, invite: 'lychee-test-invite-2026', salt, it: 600000, proof })).token;
}
const SPOTS = [{ name: '서울특별시, 대한민국', lat: 37.5665, lon: 126.978 }, { name: '부산광역시, 대한민국', lat: 35.1796, lon: 129.0756 }];

(async () => {
  let b;
  try {
    clean();
    fs.cpSync('/home/claude/lychee-plugins/plugins/letter', path.join(PDIR, 'letter'), { recursive: true });
    execSync('node tools/build-plugins.mjs', { cwd: WORKER, stdio: 'ignore' });
    execSync('./reset.sh', { cwd: '/home/claude/rp-cf/test', stdio: 'ignore' });
    const tA = await signup('aaa', 'pw-aaaaa-1'), tB = await signup('bbb', 'pw-bbbbb-1');
    const AU = (await call('apiSaveAu', tA, { name: '편지', view: 'skin:letter.mail' })).id;
    b = await chromium.launch({ args: ['--no-sandbox'] });
    const errors = [];
    const mk = async (tok, vp, dark) => {
      const c = await b.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light', hasTouch: vp.width < 500 });
      await c.addInitScript(t => { try { localStorage.setItem('rp.token', t); } catch (e) { /* 빈 페이지 */ } }, tok);
      const p = await c.newPage();
      p.on('pageerror', e => errors.push(String(e)));
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await p.route('**/api', r => {
        const j = JSON.parse(r.request().postData() || '{}');
        if (j.fn === 'apiPluginCall' && j.args[2] === 'search') return r.fulfill({ json: { ok: true, value: { items: /부산/.test(j.args[3][0]) ? [SPOTS[1]] : SPOTS } } });
        return r.continue();
      });
      await p.goto(BASE); await p.waitForSelector('.home-composer .composer', { state: 'attached' });
      return p;
    };
    const A = await mk(tA, { width: 1100, height: 1000 }), B = await mk(tB, { width: 390, height: 844 }, true);
    const txt = (p, s) => p.$eval(s, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);

    // ── 1. 홈 작성창 ──
    await A.click(`.au-tabs [data-au="${AU}"], .au-tabs button:has-text("편지")`);
    await A.waitForSelector('.composer.is-writer');
    check('편지 구분: 입력칸 대신 [편지 쓰기]', (await txt(A, '.home-composer [type=submit]')) === '편지 쓰기' && !(await A.isVisible('.home-composer textarea')) && !(await A.isVisible('.home-composer .foot-tools')));
    await A.click('.home-composer [type=submit]');
    await A.waitForSelector('.lt-form');

    // ── 2. 쓰기 창 ──
    check('위치를 고르기 전 안내, 시간 칸은 숨김', /찾기/.test(await txt(A, '.lt-place[data-side="from"] .lt-picked')) && !(await A.isVisible('.lt-span')));
    await A.fill('[name=text]', '첫 번째 문단입니다.\n\n두 번째 문단입니다. 줄이 길어지면 편지지의 폭에 맞추어 다음 줄로 넘어가고, 줄무늬와 글줄이 어긋나지 않아야 합니다.');
    await A.click('.lt-form [type=submit]');
    await A.waitForFunction(() => /보내는 사람의 위치/.test(document.querySelector('.lt-form > .lt-err').textContent));
    check('위치 없이 보내면 이유를 알려 줌', true);
    for (const [side, q] of [['from', '서울'], ['dest', '부산']]) {
      await A.fill(`[name=${side}Place]`, q);
      await A.click(`.lt-place[data-side="${side}"] [data-w=find]`);
      await A.click(`.lt-place[data-side="${side}"] .lt-found button`);
    }
    check('위치를 고르면 표시', /부산광역시/.test(await txt(A, '.lt-place[data-side="dest"] .lt-picked')));
    await A.check('[name=destVirtual]');
    check('가상의 위치면 시간 범위 칸', await A.isVisible('.lt-span'));
    check('시간 범위는 한 줄에', await A.$eval('.lt-span', e => { const t = [...e.querySelectorAll('input, select')].map(x => x.getBoundingClientRect()); return Math.max(...t.map(r => r.top)) - Math.min(...t.map(r => r.top)) < 8; }));
    await A.fill('[name=min]', '2'); await A.fill('[name=max]', '5');
    await A.click('.lt-deco summary');
    await A.selectOption('[name=d_pat]', 'lines');
    await A.fill('[name=d_env]', '#d9e2ea'); await A.fill('[name=d_stamp]', '#a03c32'); await A.fill('[name=d_markc]', '#2b3a67');
    await A.fill('[name=d_markt]', '중앙우체국');
    await A.selectOption('[name=d_mark]', 'wave');
    await A.fill('[name=themeName]', '기본 줄'); await A.click('[data-w=savetheme]');
    await A.waitForSelector('.lt-themes [data-w=theme]');
    check('테마 저장', (await txt(A, '.lt-themes [data-w=theme]')) === '기본 줄');
    const png = await A.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 360; const x = c.getContext('2d'); x.fillStyle = '#3a6b4f'; x.fillRect(0, 0, 300, 360); x.fillStyle = '#fff'; x.fillRect(60, 60, 180, 240); return c.toDataURL().split(',')[1]; });
    await A.setInputFiles('.lt-img[data-img=simg] input', { name: 's.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await A.waitForSelector('.lt-prev .lt-stamp-img');
    check('우표 이미지 올리면 미리 보기에', await A.waitForFunction(() => document.querySelector('.lt-prev .lt-stamp-img').naturalWidth > 0).then(() => true, () => false));
    await A.screenshot({ path: SHOTS + '/letter-write.png' });
    await A.$eval('.lt-deco', e => e.scrollIntoView()); await A.screenshot({ path: SHOTS + '/letter-deco.png' });
    await A.click('.lt-themes [data-w=theme]');
    check('테마를 누르면 그 모습으로(이미지 빠짐)', !(await A.$('.lt-prev .lt-stamp-img')));
    await A.keyboard.press('Escape'); await A.waitForTimeout(200);
    if (await A.$('.lt-form')) await A.click('#modal [data-act=close]');
    await A.click('.home-composer [type=submit]'); await A.waitForSelector('.lt-form');
    check('창을 닫았다 열어도 쓰던 내용', /^첫 번째/.test(await A.inputValue('[name=text]')) && await A.isChecked('[name=destVirtual]') && (await A.inputValue('[name=max]')) === '5');
    // 글꼴(사이트에 api.fonts가 있을 때)
    if (await A.$('.lt-font')) {
      check('글꼴 칸은 접혀 있고 지금 글꼴만 보임', !(await A.isVisible('.lt-font select')) && /^글꼴: 사이트의 본문 글꼴/.test(await txt(A, '.lt-font summary')));
      await A.click('.lt-font summary');
      const keys = await A.$$eval('[name=font] option', o => o.map(x => x.value).filter(v => v && v !== 'site'));
      const name = k => A.$eval(`[name=font] option[value="${k}"]`, e => e.textContent);
      await A.selectOption('[data-font-base]', keys[0]);
      await A.waitForFunction(() => /기본 글꼴을 저장/.test(document.querySelector('#toast').textContent));
      check('기본 글꼴을 바꾸면 이 편지도 따라감', (await txt(A, '[data-font-now]')) === await name(keys[0]));
      await A.selectOption('[name=font]', keys[1]);
      check('이 편지만 다른 글꼴로: 쓰기 칸과 미리 보기', (await txt(A, '[data-font-now]')) === await name(keys[1]) && await A.evaluate(() => { const g = s => getComputedStyle(document.querySelector(s)).fontFamily; return g('[name=text]') === g('.lt-prev .lt-paper') && g('[name=text]') !== getComputedStyle(document.body).fontFamily; }));
      await A.$eval('.lt-font', e => e.scrollIntoView({ block: 'center' })); await A.screenshot({ path: SHOTS + '/letter-font.png' });
      await A.click('[data-w=fonts]');
      check('[글꼴 추가]는 사이트 관리로, 쓰던 편지는 남음', await A.waitForSelector('.font-add').then(() => true, () => false));
      await A.goto(BASE + '#/'); await A.waitForSelector('.home-composer [type=submit]'); await A.click('.home-composer [type=submit]'); await A.waitForSelector('.lt-form');
      check('다시 열면 고른 글꼴 그대로', (await A.inputValue('[name=font]')) === keys[1] && /^첫 번째/.test(await A.inputValue('[name=text]')));
    } else console.log('건너뜀 글꼴(이 사이트에 api.fonts가 없음)');
    await A.click('.lt-form [type=submit]');
    await A.waitForSelector('.lt-form', { state: 'detached' });
    check('보내면 도착 예정을 알려 줌', /도착 예정: \d+월 \d+일/.test(await txt(A, '#toast')), await txt(A, '#toast'));
    check('보낸 편지는 홈에 나타나지 않음', !(await A.$('.skin-letter')));

    // ── 3. 보낸 편지·분실 ──
    await A.goto(BASE + '#/x/letter/sent'); await A.waitForSelector('.lt-out');
    check('보낸 편지: 도착 예정 범위', /도착 예정 .+ ~ .+/.test(await txt(A, '.lt-out .lt-meta')));
    await A.screenshot({ path: SHOTS + '/letter-sent.png' });
    await A.click('[data-lose]');
    check('분실 기도 문구', /발송한 편지가 분실 처리되도록 기도하겠습니까\?/.test(await txt(A, '#modal .confirm')));
    await A.click('#modal [data-c="1"]');
    check('기도하면 목록에서 사라짐', await A.waitForSelector('.lt-out', { state: 'detached' }).then(() => true, () => false));

    // ── 4. 도착한 편지 ──
    const V = { name: '받는 도시', virtual: true };
    const d = { pat: 'lines', env: '#d9e2ea', stamp: '#a03c32', markc: '#2b3a67', markt: '중앙우체국', mark: 'wave' };
    await call('apiPluginCall', tA, 'letter', 'send', [{ kind: 'slow', font: 'nanum-pen', au: AU, to: 2, fromName: '보낸 이름', toName: '받는 이름', from: SPOTS[0], dest: V, min: 1, max: 1, design: d, text: '첫 번째 문단입니다.\n\n두 번째 문단입니다. 줄이 길어지면 편지지의 폭에 맞추어 다음 줄로 넘어가고, 줄무늬와 글줄이 어긋나지 않아야 합니다.' }]);
    await B.waitForSelector('.skin-letter .lt-env', { timeout: 110000 });
    await B.evaluate(() => document.fonts.ready);
    check('상대 화면에 새로 고치지 않아도 봉투가 도착', true);
    await B.screenshot({ path: SHOTS + '/letter-feed-phone.png' });
    check('봉투에는 본문이 보이지 않음', !/첫 번째/.test(await txt(B, '.skin-letter')));
    await B.click('.skin-letter [data-lt=open]'); await B.waitForSelector('.lt-letter .lt-paper');
    check('편지지: 본문·보낸 날·도착한 날', /첫 번째 문단/.test(await txt(B, '.lt-body')) && /보낸 날 .*도착한 날/.test(await txt(B, '.lt-lhead')));
    check('휴대폰: 옆으로 넘치지 않음', await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await B.screenshot({ path: SHOTS + '/letter-thread-phone.png' });

    // ── 5. 답장(메신저) ──
    check('입력칸 대신 [답장 쓰기]', !(await B.$('#thread-tail textarea')) && (await txt(B, '#thread-tail [data-act=skin-write]')) === '답장 쓰기');
    await B.click('[data-act=skin-write]'); await B.waitForSelector('.lt-form');
    check('답장: 이름이 뒤집혀 채워짐', (await B.inputValue('[name=fromName]')) === '받는 이름' && (await B.inputValue('[name=toName]')) === '보낸 이름');
    await B.screenshot({ path: SHOTS + '/letter-reply-phone.png' });
    await B.click('[data-kind=msg]');
    check('메신저: 위치·꾸미기 숨김', !(await B.isVisible('.lt-mail')) && !(await B.isVisible('.lt-deco')));
    await B.fill('[name=text]', '메신저로 보낸 답장'); await B.click('.lt-form [type=submit]');
    check('보내면 바로 타래에', await B.waitForSelector('.lt-msg.is-mine .lt-bubble', { timeout: 8000 }).then(() => true, () => false));
    const pid = (await call('apiTimeline', tA, 0)).posts.find(p => !p.replyToId).id;
    await A.goto(BASE + '#/post/' + pid); await A.waitForSelector('.lt-letter'); await A.waitForSelector('.lt-msg');
    await A.screenshot({ path: SHOTS + '/letter-thread.png' });
    // ── 6. 플러그인을 끄면 기본 카드, 수정 단추 없음 ──
    await call('apiPluginSet', tA, 'letter', false);
    await A.goto(BASE); await A.reload(); await A.waitForSelector('#feed .post');
    check('플러그인을 끄면 기본 카드(둘만 보기 표시, 수정 단추 없음)', /둘만 보기/.test(await txt(A, '#feed')) && !(await A.$(`#feed .post[data-id="${pid}"] [data-act=edit]`)));
    check('화면 오류 없음', !errors.length, errors);
  } catch (e) { check('끝까지 진행', false, String(e)); } finally {
    if (b) await b.close();
    clean();
    execSync('node tools/build-plugins.mjs', { cwd: WORKER, stdio: 'ignore' });
  }
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok}/${results.length} passed`);
  process.exit(ok === results.length ? 0 : 1);
})();
