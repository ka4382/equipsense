import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

function readDemoPassword(role: "admin" | "engineer" | "viewer"): string {
  const privateDir = process.env.EQUIPSENSE_PRIVATE
    ? path.resolve(process.env.EQUIPSENSE_PRIVATE)
    : path.resolve(__dirname, "../../../.local-prep");
  const text = fs.readFileSync(path.join(privateDir, "DEMO_CREDENTIALS.md"), "utf-8");
  const match = text.match(new RegExp(`\\| ${role}@equipsense\\.test \\| \`([^\`]+)\``));
  if (!match) throw new Error(`Missing demo credential for ${role}`);
  return match[1];
}

test.describe("EquipSense public and authenticated journeys", () => {
  test("public landing, model performance, docs, and protected route redirect", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Spot equipment risk/i })).toBeVisible();
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/features");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/how-it-works");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/model-performance");
    await expect(page.getByRole("heading", { name: /Held-out test results/i })).toBeVisible();
    await expect(page.getByText(/HistGradientBoostingClassifier/i).first()).toBeVisible();
    await page.goto("/docs");
    await expect(page.getByRole("heading", { name: /Start with one machine/i })).toBeVisible();

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    expect(errors).toEqual([]);
  });

  test("rejects invalid login and supports isolated read-only demo tour", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email or username/i).fill("engineer");
    await page.getByRole("textbox", { name: /^password$/i }).fill("incorrect-password-value");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("alert").or(page.getByText(/invalid|incorrect/i)).first()).toBeVisible();

    await page.goto("/");
    await page.getByRole("button", { name: /explore live demo/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/read-only demo/i).first()).toBeVisible();
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /^Reports$/i })).toBeVisible();
    await expect(page.getByText(/Power BI import guide/i)).toBeVisible();
  });

  test("engineer login, real prediction, diagnostics, work orders, reports, theme, viewports & screenshots", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const password = readDemoPassword("engineer");
    const shots = path.resolve(__dirname, "../../../docs/screenshots");
    fs.mkdirSync(shots, { recursive: true });

    await page.goto("/");
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(shots, "home.png"), fullPage: false });

    await page.goto("/login");
    await page.screenshot({ path: path.join(shots, "login.png"), fullPage: false });
    await page.getByLabel(/email or username/i).fill("engineer@equipsense.test");
    await page.getByRole("textbox", { name: /^password$/i }).fill(password);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /dashboard|overview/i }).first()).toBeVisible();
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(shots, "dashboard.png"), fullPage: false });
    fs.copyFileSync(
      path.join(shots, "dashboard.png"),
      path.resolve(__dirname, "../../public/dashboard.png"),
    );

    // Equipment details
    await page.goto("/equipment/LAT-107");
    await expect(page.getByText(/LAT-107/).first()).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, "equipment-details.png"), fullPage: false });

    // Real ML prediction page
    await page.goto("/predictions");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, "predictions.png"), fullPage: false });

    // Maintenance & calendar
    await page.goto("/maintenance");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, "maintenance.png"), fullPage: false });

    // Analytics
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shots, "analytics.png"), fullPage: false });

    // Guided troubleshooting: run real diagnostic check
    await page.goto("/troubleshooting?equipment_id=MTR-101");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const runDiag = page.getByRole("button", { name: /run diagnostics/i });
    if (await runDiag.isVisible()) {
      await runDiag.click();
      await expect(page.getByText(/Diagnostic #/i).first()).toBeVisible();
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, "troubleshooting.png"), fullPage: false });

    // Reports & CSV export download
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /^Reports$/i })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, "reports.png"), fullPage: false });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /export equipment/i }).click(),
    ]);
    expect(download.suggestedFilename()).toContain("equipsense-equipment");

    // Admin route forbidden for engineer
    await page.goto("/admin/users");
    await expect(page.getByText(/access restricted/i).first()).toBeVisible();

    // Theme toggle check (dark / light)
    const themeBtn = page.getByRole("button", { name: /theme|dark|light/i }).first();
    if (await themeBtn.isVisible()) {
      await themeBtn.click();
      await page.waitForTimeout(200);
      await themeBtn.click();
    }

    // Check responsive widths for horizontal overflow
    for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [768, 1024], [390, 844], [360, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: /dashboard|overview/i }).first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `Horizontal overflow at ${width}x${height}`).toBeFalsy();
      if (width <= 390) {
        await expect(page.getByRole("button", { name: /open navigation/i })).toBeVisible();
      }
    }

    // Logout & confirm protected redirect
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /user menu/i }).click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login|\//);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);

    expect(errors).toEqual([]);
  });
});
