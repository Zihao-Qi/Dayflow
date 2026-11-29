import { expect, test, type Page } from "@playwright/test";
import { resetTestDatabase } from "./database";

const titleFor = (position: number) => `Backlog fixture task ${position}`;

test.beforeEach(() => resetTestDatabase());

async function createBacklog(page: Page) {
  const ids: string[] = [];
  for (let position = 1; position <= 65; position++) {
    const response = await page.request.post("/api/tasks", {
      data: {
        title: titleFor(position),
        date: null,
        estimateMinutes: 25,
        // Put Task 61 at a different Figure point from the other fixtures so
        // this tests a real pointer action, not forced input on an occluded dot.
        importanceScore: position === 61 ? 5 : 3
      }
    });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).id);
  }
  const bootstrap = await page.request.get("/api/bootstrap");
  expect(bootstrap.status()).toBe(200);
  const { tasks } = await bootstrap.json() as { tasks: Array<{ id: string; date: string | null; status: string }> };
  expect(tasks.filter((task) => task.date === null && task.status !== "DONE").map((task) => task.id)).toEqual(ids);
  return ids[60];
}

for (const arrangement of ["Quadrant", "Project", "Due", "Figure"]) {
  test(`${arrangement} makes Backlog task 61 and later reachable`, async ({ page }) => {
    const taskId = await createBacklog(page);
    await page.addInitScript(() => localStorage.setItem("dayflow-first-run-seen", "1"));
    await page.goto("/");
    await page.locator('[data-nav-id="backlog"]').click();
    const backlog = page.locator(".backlog-page");
    await expect(backlog.getByText("Defined, not scheduled · 65", { exact: true })).toBeVisible();
    const option = backlog.getByRole("radio", { name: arrangement, exact: true });
    await option.click();
    await expect(option).toBeChecked();

    const task61 = backlog.getByRole("button", { name: `${titleFor(61)}, Standalone, 25m`, exact: true });
    await expect(task61).toBeVisible();
    await expect(backlog.getByRole("button", { name: `${titleFor(65)}, Standalone, 25m`, exact: true })).toBeVisible();
    await expect(backlog.locator(".matrix-persistent-task")).toHaveCount(65);
    await task61.click();

    if (arrangement === "Figure") {
      const selected = backlog.locator(".matrix-selection-caption");
      await expect(selected.getByText(titleFor(61), { exact: true })).toBeVisible();
      await expect(selected.getByRole("button", { name: "Today", exact: true })).toBeVisible();
    } else {
      const rail = page.getByRole("complementary", { name: "Focus rail", exact: true });
      await expect(rail.getByLabel("Focus task", { exact: true })).toHaveValue(taskId);
    }
  });
}
