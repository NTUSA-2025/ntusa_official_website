import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

test.describe("LocaleSwitcher E2E", () => {
  for (const height of [667, 500]) {
    test(`authenticated mobile drawer can scroll to language controls at ${height}px`, async ({ page, context }, testInfo) => {
      await context.addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE }]);
      await page.route("**/api/auth/session", (route) => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: { name: "Test Admin", email: "test-admin@ntusa.ntu.edu.tw", role: "admin", department: "資訊部" },
          expires: "2099-01-01T00:00:00.000Z",
        }),
      }));
      await page.setViewportSize({ width: 375, height });
      await page.goto(`${BASE}/about`, { waitUntil: "networkidle" });
      const drawer = page.locator("#drawer");
      await expect(drawer.locator('a[href="/student-rights/cases/manage"]')).toHaveCount(1);
      await page.getByRole("button", { name: "Open menu", exact: true }).click();
      await expect(drawer).toHaveClass(/\bopen\b/);

      const closeButton = drawer.getByRole("button", { name: "Close menu", exact: true });
      await expect(closeButton).toBeInViewport({ ratio: 1 });
      const originalPageScroll = await page.evaluate(() => window.scrollY);
      const nav = drawer.locator(".drawer-nav");
      // Use user scrolling before clicking; Playwright's auto-scroll would mask this regression.
      await nav.hover();
      await page.mouse.wheel(0, 2000);
      await expect.poll(() => nav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      const switcher = drawer.locator(".locale-switcher--drawer");
      await expect(switcher).toBeInViewport({ ratio: 1 });
      await expect(closeButton).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(originalPageScroll);
      const screenshotPath = testInfo.outputPath("scrolled-mobile-menu.png");
      await page.screenshot({ path: screenshotPath });
      await testInfo.attach("scrolled-mobile-menu", { path: screenshotPath, contentType: "image/png" });

      await switcher.locator("button").filter({ hasText: "中" }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
      await expect(drawer).not.toHaveClass(/\bopen\b/);
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    });
  }

  test("authenticated desktop nav groups management actions without overflow", async ({ page, context }) => {
    await context.addCookies([
      {
        name: "NEXT_LOCALE",
        value: "en",
        url: BASE,
      },
    ]);
    await page.route("**/api/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            name: "Test Admin",
            email: "test-admin@ntusa.ntu.edu.tw",
            role: "admin",
            department: "資訊部",
          },
          expires: "2099-01-01T00:00:00.000Z",
        }),
      });
    });
    await page.setViewportSize({ width: 1101, height: 800 }); // narrowest desktop width (hamburger at max-width: 1100px)
    await page.goto(`${BASE}/about`, { waitUntil: "networkidle" });

    const adminTrigger = page.locator(".nav-admin-trigger");
    await expect(adminTrigger).toBeVisible();
    await expect(adminTrigger).toHaveText(/Admin/);

    const navBounds = await page.locator("header.navbar").evaluate((header) => {
      const links = header.querySelector(".nav-links");
      if (!(links instanceof HTMLElement)) throw new Error("Desktop navigation is missing");
      return {
        headerLeft: header.getBoundingClientRect().left,
        headerRight: header.getBoundingClientRect().right,
        linksLeft: links.getBoundingClientRect().left,
        linksRight: links.getBoundingClientRect().right,
      };
    });
    expect(navBounds.linksLeft).toBeGreaterThanOrEqual(navBounds.headerLeft);
    expect(navBounds.linksRight).toBeLessThanOrEqual(navBounds.headerRight);

    await adminTrigger.click();
    const adminMenu = page.locator("#desktop-admin-menu");
    await expect(adminMenu).toBeVisible();
    await expect(adminMenu.locator('[role="menuitem"]')).toHaveCount(5);
    await expect(adminMenu.locator('a[href="/editor"]')).toHaveCount(1);
    await expect(adminMenu.locator('a[href="/review"]')).toHaveCount(1);
    await expect(adminMenu.locator('a[href="/minutes/upload"]')).toHaveCount(1);
    await expect(adminMenu.locator('a[href="/student-rights/cases/manage"]')).toHaveCount(1);
    await expect(adminMenu.locator('a[href="/student-rights/cases/audit"]')).toHaveCount(0);
  });

  test("legacy hash redirects and navbar uses path routes", async ({ page }) => {
    await page.goto(`${BASE}/#about`, { waitUntil: "networkidle" });

    await expect(page).toHaveURL(`${BASE}/about`);
    await expect(page.locator('header a[href="/about"]')).toHaveClass(/\bactive\b/);

    const formsLink = page.locator('header a[href="/forms"]');
    await expect(formsLink).toHaveCount(1);
    await formsLink.click();

    await expect(page).toHaveURL(`${BASE}/forms`);
    await expect(formsLink).toHaveClass(/\bactive\b/);
    await expect(page.locator('header a[href="/about"]')).not.toHaveClass(/\bactive\b/);
  });

  test("1. Default landing — zh-TW", async ({ page }) => {
    await page.goto(BASE, { waitUntil: "networkidle" });

    const htmlLang = await page.locator("html").getAttribute("lang");
    expect(htmlLang, "html[lang] should be zh-TW").toBe("zh-TW");

    const title = await page.title();
    expect(title, "document title").toContain("臺大學生會官網");

    const h1 = page.locator("h1").first();
    await expect(h1, "hero h1").toContainText("臺大學生會");

    await expect(
      page.locator("nav").first(),
      "navbar should contain 首頁"
    ).toContainText("首頁");

    // Scope to the desktop navbar switcher; the drawer-variant switcher
    // is also in the DOM at all times (drawer hides via transform, not display).
    const zhBtn = page
      .locator('.locale-switcher--desktop button[aria-pressed="true"]')
      .first();
    await expect(zhBtn, "中 button should be aria-pressed=true").toBeVisible();
    const label = await zhBtn.textContent();
    expect(label?.trim(), "active button label").toBe("中");
  });

  test("2. Click EN — switches to English", async ({ page }) => {
    await page.goto(BASE, { waitUntil: "networkidle" });

    const enBtn = page
      .locator(".locale-switcher button")
      .filter({ hasText: "EN" })
      .first();
    await expect(enBtn).toBeVisible();
    await enBtn.click();

    // Wait for the document reload to apply the new cookie.
    await page.waitForFunction(() => {
      return document.documentElement.getAttribute("lang") === "en";
    }, { timeout: 8000 });

    const htmlLang = await page.locator("html").getAttribute("lang");
    expect(htmlLang, "html[lang] after EN click").toBe("en");

    await expect(
      page.locator("nav").first(),
      "navbar should show Home"
    ).toContainText("Home");
    await expect(
      page.locator("nav").first(),
      "navbar should NOT show 首頁"
    ).not.toContainText("首頁");

    const h1 = page.locator("h1").first();
    await expect(h1, "hero h1 in English").toContainText(
      "NTU Student Association"
    );

    const enPressed = page
      .locator(".locale-switcher button")
      .filter({ hasText: "EN" })
      .first();
    await expect(enPressed, "EN button aria-pressed=true").toHaveAttribute(
      "aria-pressed",
      "true"
    );

    const zhBtn = page
      .locator(".locale-switcher button")
      .filter({ hasText: "中" })
      .first();
    await expect(zhBtn, "中 button aria-pressed=false").toHaveAttribute(
      "aria-pressed",
      "false"
    );

    const cookies = await page.context().cookies();
    const localeCookie = cookies.find((c) => c.name === "NEXT_LOCALE");
    expect(localeCookie, "NEXT_LOCALE cookie exists").toBeDefined();
    expect(localeCookie?.value, "NEXT_LOCALE cookie value").toBe("en");
    expect(localeCookie?.sameSite, "NEXT_LOCALE SameSite").toBe("Strict");
  });

  test("3. Click 中 — switches back to Chinese", async ({ page }) => {
    await page.goto(BASE, { waitUntil: "networkidle" });

    // First switch to EN
    const enBtn = page
      .locator(".locale-switcher button")
      .filter({ hasText: "EN" })
      .first();
    await enBtn.click();
    await page.waitForFunction(() => {
      return document.documentElement.getAttribute("lang") === "en";
    }, { timeout: 8000 });

    // Now switch back to 中
    const zhBtn = page
      .locator(".locale-switcher button")
      .filter({ hasText: "中" })
      .first();
    await zhBtn.click();
    await page.waitForFunction(() => {
      return document.documentElement.getAttribute("lang") === "zh-TW";
    }, { timeout: 8000 });

    const htmlLang = await page.locator("html").getAttribute("lang");
    expect(htmlLang, "html[lang] should revert to zh-TW").toBe("zh-TW");

    await expect(
      page.locator("nav").first(),
      "navbar should show 首頁 again"
    ).toContainText("首頁");

    const cookies = await page.context().cookies();
    const localeCookie = cookies.find((c) => c.name === "NEXT_LOCALE");
    expect(localeCookie?.value, "NEXT_LOCALE cookie value").toBe("zh-TW");
    expect(localeCookie?.sameSite, "NEXT_LOCALE SameSite").toBe("Strict");
  });

  test("4. Reload persists EN locale", async ({ page, context }) => {
    await context.addCookies([
      {
        name: "NEXT_LOCALE",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.reload({ waitUntil: "networkidle" });

    const h1 = page.locator("h1").first();
    await expect(h1, "hero h1 after reload").toContainText(
      "NTU Student Association"
    );
  });

  test("5. /about honors NEXT_LOCALE=en cookie and /campus-tools returns 404", async ({
    page,
    context,
  }) => {
    await context.addCookies([
      {
        name: "NEXT_LOCALE",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto(`${BASE}/about`, { waitUntil: "networkidle" });

    const h1 = page.locator("h1").first();
    await expect(h1, "about h1 in English").toContainText("About");
    await expect(h1, "about h1 should NOT be Chinese").not.toContainText(
      "關於我們"
    );

    const campusToolsRes = await page.goto(`${BASE}/campus-tools`, {
      waitUntil: "networkidle",
    });
    expect(campusToolsRes?.status(), "/campus-tools should return 404").toBe(
      404
    );
  });

  test("6. Mobile drawer switcher flips locale", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(BASE, { waitUntil: "networkidle" });

    // Open hamburger — aria-label is locale-dependent, try both
    const hamburger = page
      .locator('button[aria-label="開啟選單"], button[aria-label="Open menu"]')
      .first();
    await expect(hamburger, "hamburger button visible").toBeVisible();
    await hamburger.click();

    // Drawer should open and show the drawer variant switcher
    const drawerSwitcher = page.locator(".locale-switcher--drawer");
    await expect(drawerSwitcher, "drawer locale-switcher visible").toBeVisible();

    // Click EN inside the drawer
    const enBtnDrawer = drawerSwitcher
      .locator("button")
      .filter({ hasText: "EN" });
    await enBtnDrawer.click();

    // Drawer hides via transform: translateX(100%), so the element stays
    // in the DOM with a non-zero bounding box. Assert on the .open class
    // dropping from .drawer instead of toBeHidden() on the switcher.
    await expect(
      page.locator(".drawer"),
      "drawer should lose .open class after switch (onSwitch=closeDrawer)"
    ).not.toHaveClass(/\bopen\b/, { timeout: 5000 });

    // Locale should flip
    await page.waitForFunction(() => {
      return document.documentElement.getAttribute("lang") === "en";
    }, { timeout: 8000 });

    const htmlLang = await page.locator("html").getAttribute("lang");
    expect(htmlLang, "html[lang] after drawer EN click").toBe("en");
  });

  test("mobile locale change clears pages cached in the previous language", async ({ page, context }) => {
    await context.addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE }]);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.locator('#drawer a[href="/cases"]').click();
    await expect(page.locator("h1").first()).toContainText("Case");
    await page.locator("header .nav-logo").click();
    await expect(page.locator("h1").first()).toContainText("NTU Student Association");

    await page.getByRole("button", { name: "Open menu" }).click();
    await page.locator(".locale-switcher--drawer button").filter({ hasText: "中" }).click();

    await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
    expect(await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.toJSON().type)).toBe("reload");

    await page.getByRole("button", { name: "開啟選單" }).click();
    await page.locator('#drawer a[href="/cases"]').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
    await expect(page.locator("h1").first()).toContainText("案件");
  });

  test("7. English navigation keeps the bilingual brand name", async ({
    page,
    context,
  }) => {
    await context.addCookies([
      {
        name: "NEXT_LOCALE",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto(BASE, { waitUntil: "networkidle" });

    const desktopBrand = page.locator("header .logo-text");
    await expect(desktopBrand.locator(".logo-title")).toHaveText(
      "國立臺灣大學學生會"
    );
    await expect(desktopBrand.locator(".logo-sub")).toHaveText(
      "NTU Student Association"
    );

    await page.setViewportSize({ width: 375, height: 800 });
    const hamburger = page.locator('button[aria-label="Open menu"]');
    await expect(hamburger, "mobile menu button").toBeVisible();
    await hamburger.click();

    const drawerBrand = page.locator(".drawer .logo-text");
    await expect(drawerBrand.locator(".logo-title")).toHaveText(
      "國立臺灣大學學生會"
    );
    await expect(drawerBrand.locator(".logo-sub")).toHaveText(
      "NTU Student Association"
    );
  });
});
