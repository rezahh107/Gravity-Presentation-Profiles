import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const base = process.env.WU21_BASE_URL;
const wp = process.env.WU21_WP_PATH;
const wpCli = process.env.WU21_WP_CLI;
const evidence = process.env.WU21_ARTIFACT_DIR;
if (![base, wp, wpCli, evidence].every(Boolean)) {
  throw new Error('Bilingual admin acceptance requires the existing pinned WU21 WordPress environment.');
}

function wpEval(code) {
  return execFileSync('php', [wpCli, '--path=' + wp, 'eval', code], {
    encoding: 'utf8',
    env: process.env,
  }).trim();
}
function setUserLocale(locale) {
  const readback = wpEval(
    '$u=get_user_by("login","bootstrap_admin");' +
    'if (!$u) { throw new Exception("Missing WU21 admin"); }' +
    'update_user_meta($u->ID, "locale", ' + JSON.stringify(locale) + ');' +
    'echo get_user_locale($u);'
  );
  if (readback !== locale) throw new Error('Native WordPress locale readback differs from requested ' + locale + ': ' + readback);
}

const settingsUrl = base + '/wp-admin/admin.php?page=gf_settings&subview=gravity-presentation-profiles';
const report = { id: 'GPP-BILINGUAL-ADMIN-HELP-001', status: 'FAIL', locales: {}, browser: 'chromium' };
const localeTrace = path.join(evidence, 'gpp-wu21-locale-trace.jsonl');
writeFileSync(localeTrace, '');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  setUserLocale('en_US');
  await page.goto(base + '/wp-login.php', { waitUntil: 'domcontentloaded' });
  await page.fill('#user_login', 'bootstrap_admin');
  await page.fill('#user_pass', 'wu21-bootstrap-pass-2026');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.click('#wp-submit'),
  ]);

  for (const locale of ['en_US', 'fa_IR']) {
    setUserLocale(locale);
    await page.goto(settingsUrl, { waitUntil: 'networkidle' });
    const guide = page.locator('.gpp-in-plugin-help');
    await guide.waitFor({ state: 'visible', timeout: 30000 });
    if (await guide.getAttribute('data-gpp-help-locale') !== locale) {
      throw new Error('Wrong Help language for native user locale ' + locale);
    }

    const fa = locale === 'fa_IR';
    const direction = fa ? 'rtl' : 'ltr';
    if (await guide.getAttribute('dir') !== direction) {
      throw new Error('Help direction mismatch for ' + locale);
    }
    if (await page.getByText(fa ? 'بسته‌های پروفایل اعلانی' : 'Declarative Profile Packages', { exact: true }).count() < 1) {
      const browserTexts = await page.locator('h1, h2, h3, h4, th, label, legend').allTextContents();
      const phpProbe = wpEval(
        '$u=get_user_by("login","bootstrap_admin");' +
        '$domain="gravity-presentation-profiles";' +
        '$file=dirname(GPP_PLUGIN_FILE)."/languages/".$domain."-fa_IR.mo";' +
        '$switched=switch_to_user_locale($u->ID);' +
        '$result=array(' +
          '"user_locale"=>get_user_locale($u),' +
          '"request_locale"=>determine_locale(),' +
          '"active_locale"=>get_locale(),' +
          '"switched"=>$switched,' +
          '"domain_loaded_before"=>is_textdomain_loaded($domain),' +
          '"plugin_basename"=>plugin_basename(GPP_PLUGIN_FILE),' +
          '"mo_file_readable"=>is_readable($file),' +
          '"registry_path"=>$GLOBALS["wp_textdomain_registry"]->get($domain,"fa_IR"),' +
          '"translation"=>__("Declarative Profile Packages",$domain),' +
          '"domain_loaded_after"=>is_textdomain_loaded($domain)' +
        ');' +
        'if($switched){restore_previous_locale();}' +
        'echo wp_json_encode($result,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);'
      );
      report.diagnostics = {
        browser_headings: browserTexts.filter(s => s.includes('Profile') || s.includes('پروفایل') || s.includes('Guide') || s.includes('راهنما')).slice(0, 35),
        browser_has_english: (await page.locator('body').innerText()).includes('Declarative Profile Packages'),
        wp_probe: phpProbe,
        request_trace: existsSync(localeTrace) ? readFileSync(localeTrace, 'utf8').trim().split('\n').slice(-25).map(s => JSON.parse(s)) : [],
      };
      throw new Error('Native gettext did not translate the GPP settings heading for ' + locale + ': ' + JSON.stringify(report.diagnostics));
    }
    if (await page.getByText(fa ? 'راهنمای محصول' : 'Product Guide', { exact: true }).count() < 1) {
      throw new Error('Native gettext did not translate GPP Help heading for ' + locale);
    }
    const topics = guide.locator('details.gpp-help-topic');
    const count = await topics.count();
    const expectedTopicIds = [
      'gpp-help-start', 'gpp-help-dependencies', 'gpp-help-form',
      'gpp-help-generic', 'gpp-help-schema', 'gpp-help-authoring',
      'gpp-help-import', 'gpp-help-shared', 'gpp-help-print',
      'gpp-help-inbox', 'gpp-help-inbox-two', 'gpp-help-entry',
      'gpp-help-mapping', 'gpp-help-health', 'gpp-help-rollback',
      'gpp-help-diagnostics', 'gpp-help-security', 'gpp-help-recovery',
    ];
    if (count !== expectedTopicIds.length) throw new Error('Missing shipped feature topics for ' + locale + ': ' + count);
    const topicIds = await topics.locator('summary').evaluateAll(elements => elements.map(el => el.id));
    if (JSON.stringify(topicIds) !== JSON.stringify(expectedTopicIds)) {
      throw new Error('Shipped Help topic inventory mismatch for ' + locale + ': ' + JSON.stringify(topicIds));
    }
    for (const id of expectedTopicIds) {
      if (await guide.locator('nav a[href="#' + id + '"]').count() !== 1) {
        throw new Error('Help navigation target is not reachable for ' + locale + ': ' + id);
      }
    }
    const inboxTwo = topics.filter({ has: page.locator('summary#gpp-help-inbox-two') });
    const inboxTwoText = await inboxTwo.textContent();
    for (const identifier of [
      '[gpp_inbox_2 form="11" native_page="42"]',
      'GPP — Inbox 2',
      'Gravity Forms form ID',
      'Published Native Gravity Flow Inbox page ID',
      'Inbox source',
    ]) {
      if (!inboxTwoText.includes(identifier)) {
        throw new Error('Missing Inbox 2 Help setup identifier for ' + locale + ': ' + identifier);
      }
    }
    // Exact current compatibility guidance, not just a version token.
    const expectedCompatibility = fa
      ? "سازگاری فعلی: نسخهٔ Gravity Flow 3.1.0 حداقل مصوب GPP است، اما شمارهٔ نسخه به‌تنهایی باعث پذیرش یا رد Inbox 2 نمی‌شود. Inbox 2 فقط وقتی قابل استفاده است که قراردادهای بومی لازم برای عضویت صندوق، کارها، فیلدها، ناوبری و مجوزها در میزبان واقعی موجود و احراز شده باشند؛ در غیر این صورت بدون جایگزین‌کردن مالکیت بومی گردش کار، fail closed می‌شود. شواهد انتشار برای رفتارهای حساس به میزبان ممکن است همچنان به بسته/نسخه‌ای که صریحاً احراز شده محدود باشد و سازگاری نسخه‌های دیگر را خودکار اثبات نمی‌کند. پس از ارتقای Gravity Flow یا میزبان مرتبط، قابلیت‌های متأثر را دوباره احراز کنید. صندوق بومی (Inbox 1) مسیر جایگزین بومی در محدودهٔ شرایط احرازشده و مجوزهای خودش باقی می‌ماند. کنترل‌های سازگاری یا دسترسی را دور نزنید."
      : "Current compatibility: Gravity Flow 3.1.0 is the approved minimum for GPP, but a version number alone neither admits nor rejects Inbox 2. Inbox 2 is usable only when the required native Inbox membership, task, field, navigation and authorization contracts are available and qualify on the actual host; otherwise it fails closed without replacing native workflow authority. Release evidence for host-sensitive behavior may still be bounded to an explicitly qualified package/version and does not automatically prove other host versions. After a Gravity Flow or related host upgrade, re-qualify the affected capabilities. Native Inbox (Inbox 1) remains the native fallback within its own qualified host conditions and authorization requirements. Do not bypass compatibility or access checks.";
    const compatibilityParagraphs = await inboxTwo.locator('p').allTextContents();
    if (compatibilityParagraphs.filter(text => text === expectedCompatibility).length !== 1) {
      throw new Error('Missing or inaccurate Inbox 2 compatibility guidance for ' + locale);
    }
    const summary = topics.first().locator('summary');
    const targetId = await summary.getAttribute('id');
    if (!targetId || await guide.locator('nav a[href="#' + targetId + '"]').count() !== 1) {
      throw new Error('Help navigation target is not reachable for ' + locale);
    }
    await summary.focus();
    await page.keyboard.press('Enter');
    if (!(await topics.first().evaluate(el => el.open))) throw new Error('Help keyboard disclosure failed for ' + locale);
    if (await guide.locator('code[dir="ltr"]').count() < 1) {
      throw new Error('Technical identifiers are not directionally isolated for ' + locale);
    }
    if (await guide.locator('select[data-gpp-locale-toggle]').count() !== 0) {
      throw new Error('Unexpected GPP-owned language selector');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const geometry = await guide.evaluate(el => ({
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
    }));
    if (geometry.scrollWidth > geometry.clientWidth + 2) {
      throw new Error('Help causes horizontal overflow at 390px in ' + locale + ': ' + JSON.stringify(geometry));
    }
    report.locales[locale] = { gettext: true, topicCount: count, direction, keyboard: true, viewport: 390, geometry, compatibilityGuidance: true };
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  report.status = 'PASS';
} catch (error) {
  report.error = String(error?.stack || error);
  throw error;
} finally {
  try { setUserLocale('en_US'); } catch (error) { report.restore_error = String(error); report.status = 'FAIL'; }
  writeFileSync(path.join(evidence, 'bilingual-admin-help-browser-results.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
if (report.status !== 'PASS') throw new Error('Bilingual acceptance could not restore the initial native WordPress language state');
console.log('GPP_BILINGUAL_ADMIN_HELP_BROWSER_PASS');
