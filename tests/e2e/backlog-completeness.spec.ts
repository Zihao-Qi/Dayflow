import { expect, test, type Page } from "@playwright/test";
import { resetTestDatabase } from "./database";

const titleFor = (position: number) => `Backlog fixture task ${position}`;

test.beforeEach(() => resetTestDatabase());

async function createBacklog(page: Page, isolatedPositions = [61]) {
  const ids: string[] = [];
  for (let position = 1; position <= 65; position++) {
    const response = await page.request.post("/api/tasks", {
      data: {
        title: titleFor(position),
        date: null,
        estimateMinutes: 25,
        importanceScore: isolatedPositions.includes(position) ? 5 : 3
      }
    });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).id);
  }
  const bootstrap = await page.request.get("/api/bootstrap");
  expect(bootstrap.status()).toBe(200);
  const { tasks } = await bootstrap.json() as { tasks: Array<{ id: string; date: string | null; status: string }> };
  expect(tasks.filter((task) => task.date === null && task.status !== "DONE").map((task) => task.id)).toEqual(ids);
  return { ids, task61: ids[60] };
}

for (const arrangement of ["Quadrant", "Project", "Due", "Figure"]) {
  test(`${arrangement} makes Backlog task 61 and later reachable`, async ({ page }) => {
    const { task61: taskId } = await createBacklog(page);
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

test("a shared Figure point lets pointer and keyboard users select every task", async ({ page }) => {
  const { ids } = await createBacklog(page, [1, 61, 65]);
  await page.addInitScript(() => localStorage.setItem("dayflow-first-run-seen", "1"));
  await page.goto("/");
  await page.locator('[data-nav-id="backlog"]').click();
  const backlog = page.locator(".backlog-page");
  await backlog.getByRole("radio", { name: "Figure", exact: true }).click();
  await expect(backlog.locator(".matrix-layout-figure.matrix-phase-open")).toBeVisible();
  const dot = backlog.getByRole("button", { name: `${titleFor(65)}, Standalone, 25m`, exact: true });
  await dot.click(); // The top dot must receive an actual pointer event.
  const selected = backlog.locator(".matrix-selection-caption");
  await expect(selected.getByRole("button", { name: "Today", exact: true })).toBeVisible();
  const picker = selected.getByRole("group", { name: "Tasks at this Figure point" });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("button")).toHaveCount(3);
  const choice = (position: number) => picker.getByRole("button", { name: `${titleFor(position)} · Standalone · 25m`, exact: true });
  await expect(choice(65)).toHaveAttribute("aria-pressed", "true");

  await dot.press("Enter");
  await expect(picker).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(choice(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(choice(1)).toHaveAttribute("aria-pressed", "true");
  await expect(selected.getByLabel(`Pick a day for ${titleFor(1)}`)).toBeVisible();

  await choice(61).click();
  await expect(choice(61)).toHaveAttribute("aria-pressed", "true");
  await expect(selected.getByLabel(`Pick a day for ${titleFor(61)}`)).toBeVisible();
  const scheduled = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/tasks/${ids[60]}` && response.request().method() === "PATCH");
  await selected.getByRole("button", { name: "Today", exact: true }).click();
  expect((await scheduled).status()).toBe(200);
  const bootstrap = await page.request.get("/api/bootstrap");
  expect(bootstrap.status()).toBe(200);
  const { tasks } = await bootstrap.json();
  expect(tasks).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: ids[0], date: null }),
    expect.objectContaining({ id: ids[60], date: expect.any(String) }),
    expect.objectContaining({ id: ids[64], date: null })
  ]));
  await expect(backlog.getByRole("button", { name: `${titleFor(61)}, Standalone, 25m`, exact: true })).toHaveCount(0);
});
