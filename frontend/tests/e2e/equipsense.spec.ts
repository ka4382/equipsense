import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

function readDemoPassword(role: "admin" | "engineer" | "viewer"): string {
  const file = path.resolve(__dirname, "../../../.local-prep/DEMO_CREDENTIALS.md");
  const text = fs.readFileSync(file, "utf-8");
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
    await page.goto("/model-performance");
    await expect(page.getByRole("heading", { name: /Held-out test results/i })).toBeVisible();
    await expect(page.getByText(/HistGradientBoostingClassifier/i).first()).toBeVisible();
    await page.goto("/docs");
    await expect(page.getByRole("heading", { name: /Start with one machine/i })).toBeVisible();

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    expect(errors).toEqual([]);
  });

  test("rejects invalid login and supports read-only demo tour", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/username or email/i).fill("engineer");
    await page.getByLabel(/password/i).fill("incorrect-password-value");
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

  test("engineer login, prediction, troubleshooting, maintenance, reports and screenshots", async ({ page }) => {
    const password = readDemoPassword("engineer");
    const shots = path.resolve(__dirname, "../../../docs/screenshots");
    fs.mkdirSync(shots, { recursive: true });

    await page.goto("/");
    await page.screenshot({ path: path.join(shots, "home.png"), fullPage: false });

    await page.goto("/login");
    await page.screenshot({ path: path.join(shots, "login.png"), fullPage: false });
    await page.getByLabel(/username or email/i).fill("engineer@equipsense.test");
    await page.getByLabel(/password/i).fill(password);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /dashboard|overview/i }).first()).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(shots, "dashboard.png"), fullPage: false });
    fs.copyFileSync(
      path.join(shots, "dashboard.png"),
      path.resolve(__dirname, "../../public/dashboard.png"),
    );

    await page.goto("/equipment/LAT-107");
    await expect(page.getByText(/LAT-107/).first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "equipment-details.png"), fullPage: false });

    await page.goto("/predictions");
    await expect(page.getByRole("heading", { name: /predictions/i }).first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "predictions.png"), fullPage: false });

    await page.goto("/maintenance");
    await expect(page.getByRole("heading", { name: /maintenance/i }).first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "maintenance.png"), fullPage: false });

    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: /analytics/i }).first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "analytics.png"), fullPage: false });

    await page.goto("/troubleshooting");
    await expect(page.getByRole("heading", { name: /troubleshooting/i }).first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "troubleshooting.png"), fullPage: false });

    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /^Reports$/i })).toBeVisible();
    await page.screenshot({ path: path.join(shots, "reports.png"), fullPage: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: /open navigation/i })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBeFalsy();
  });
});
