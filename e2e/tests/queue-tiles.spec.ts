import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.getByTestId("email-input").fill(`user-${randomUUID()}@example.com`);
  await page.getByTestId("password-input").fill("correct horse battery");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app-shell")).toBeVisible();
}

type Filament = { type: string; color: string; grams: number };

// The queue is set up through the API; creating and queuing projects has its own tests.
async function queueByApi(
  page: Page,
  project: { title: string; minutes: number; filaments: Filament[] },
  quantity: number,
) {
  const created = await page.request.post("/api/projects", {
    data: {
      title: project.title,
      plates: [{ estimatedMinutes: project.minutes, filamentGrams: 1 }],
      filaments: project.filaments,
    },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const queued = await page.request.post(`/api/projects/${id}/jobs`, { data: { quantity } });
  expect(queued.status()).toBe(201);
}

const minute = 60_000;
const day = 24 * 60 * minute;

function after(start: number, minutes: number): string {
  return new Date(start + minutes * minute).toISOString();
}

async function queueSample(page: Page) {
  await queueByApi(
    page,
    {
      title: "Shelf",
      minutes: 120,
      filaments: [
        { type: "PLA", color: "#aabbcc", grams: 50 },
        { type: "PETG", color: "#ff0000", grams: 10 },
      ],
    },
    2,
  );
  await queueByApi(
    page,
    {
      title: "Clip",
      minutes: 30,
      filaments: [
        // The same filament as the shelf's, written in capitals.
        { type: "PLA", color: "#AABBCC", grams: 5 },
        { type: "TPU", color: "#000000", grams: 3 },
      ],
    },
    1,
  );
  await queueByApi(
    page,
    {
      title: "Vase",
      minutes: 60,
      filaments: [
        { type: "PLA Silk", color: "#c0c0c0", grams: 40 },
        { type: "ASA", color: "#00ff00", grams: 1 },
      ],
    },
    1,
  );
}

test("the tiles show when the queue is done, what finishes next and the filament it needs", async ({
  page,
}) => {
  await signUp(page);
  await queueSample(page);
  const now = Date.now();
  await page.clock.setFixedTime(now);
  await page.goto("/queue");

  const allDone = page.getByTestId("tile-all-done");
  await expect(allDone.getByTestId("tile-all-done-time")).toHaveAttribute(
    "datetime",
    after(now, 330),
  );
  await expect(allDone.getByTestId("tile-all-done-total")).toHaveAttribute("data-minutes", "330");

  const next = page.getByTestId("tile-next");
  const later = next.getByTestId("tile-later-job");
  await expect(next.getByTestId("tile-next-title")).toHaveText("Shelf");
  await expect(next.getByTestId("tile-next-duration")).toHaveAttribute("data-minutes", "120");
  await expect(next.getByTestId("tile-next-running")).toHaveCount(0);
  await expect(later.getByTestId("tile-later-title")).toHaveText(["Shelf", "Clip", "Vase"]);
  const laterTimes = later.getByTestId("tile-later-time");
  await expect(laterTimes.nth(0)).toHaveAttribute("datetime", after(now, 240));
  await expect(laterTimes.nth(1)).toHaveAttribute("datetime", after(now, 270));
  await expect(laterTimes.nth(2)).toHaveAttribute("datetime", after(now, 330));

  const filaments = page.getByTestId("tile-filaments");
  await expect(filaments.getByTestId("filament-need")).toHaveCount(4);
  const expected = [
    { type: "PLA", color: "#aabbcc", grams: "105" },
    { type: "PLA Silk", color: "#c0c0c0", grams: "40" },
    { type: "PETG", color: "#ff0000", grams: "20" },
    { type: "TPU", color: "#000000", grams: "3" },
  ];
  for (const [index, { type, color, grams }] of expected.entries()) {
    const row = filaments.getByTestId("filament-need").nth(index);
    await expect(row).toHaveAttribute("data-type", type);
    await expect(row).toHaveAttribute("data-color", color);
    await expect(row).toHaveAttribute("data-grams", grams);
  }
  await expect(filaments.getByTestId("tile-filament-total")).toHaveAttribute("data-grams", "169");

  // Two prints at once: the shorter one finishes first, the others follow in queue order.
  const jobs = page.getByTestId("queue-job");
  const job = (title: string) => jobs.filter({ has: page.getByText(title, { exact: true }) });
  await job("Clip").getByTestId("queue-job-start").click();
  await job("Vase").getByTestId("queue-job-start").click();
  await expect(next.getByTestId("tile-next-title")).toHaveText("Clip");
  await expect(next.getByTestId("tile-next-time")).toHaveAttribute("datetime", after(now, 30));
  await expect(next.getByTestId("tile-next-running")).toHaveAttribute("data-count", "2");
  await expect(later.getByTestId("tile-later-title")).toHaveText(["Shelf", "Shelf", "Vase"]);
  await expect(laterTimes.nth(0)).toHaveAttribute("datetime", after(now, 120));
  await expect(laterTimes.nth(1)).toHaveAttribute("datetime", after(now, 240));
  await expect(laterTimes.nth(2)).toHaveAttribute("datetime", after(now, 330));
});

test("the filament tile opens a list of every filament and the projects that need it", async ({
  page,
}) => {
  await signUp(page);
  await queueSample(page);
  await page.goto("/queue");

  await page.getByTestId("tile-filaments").click();
  const sheet = page.getByTestId("filament-sheet");
  const rows = sheet.getByTestId("filament-need");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(4)).toHaveAttribute("data-type", "ASA");
  await expect(rows.nth(4)).toHaveAttribute("data-grams", "1");
  const pla = rows.nth(0).getByTestId("filament-need-project");
  await expect(pla).toHaveCount(2);
  await expect(pla.nth(0)).toContainText("Shelf");
  await expect(pla.nth(0)).toHaveAttribute("data-jobs", "2");
  await expect(pla.nth(1)).toContainText("Clip");
  await expect(pla.nth(1)).toHaveAttribute("data-jobs", "1");

  await sheet.getByTestId("filament-sheet-close").click();
  await expect(sheet).toBeHidden();
});

test("the printed time of the last seven days shows one bar per day", async ({ page }) => {
  await signUp(page);
  await queueSample(page);
  const now = Date.now();
  await page.clock.setFixedTime(now);
  await page.goto("/queue");

  const days = page.getByTestId("tile-history-day");
  await expect(days).toHaveCount(7);
  await expect(days.nth(6)).toHaveAttribute("data-today", "true");
  await expect(page.getByTestId("tile-history-total")).toHaveAttribute("data-minutes", "0");

  const jobs = page.getByTestId("queue-job");
  const job = (title: string) => jobs.filter({ has: page.getByText(title, { exact: true }) });
  await job("Clip").getByTestId("queue-job-start").click();
  await job("Clip").getByTestId("queue-job-finish").click();
  await expect(page.getByTestId("toast")).toBeVisible();
  await expect(days.nth(6)).toHaveAttribute("data-minutes", "30");
  await expect(page.getByTestId("tile-history-total")).toHaveAttribute("data-minutes", "30");

  // Two days later the same print sits on the bar two days back, and today has none yet.
  await page.clock.setFixedTime(now + 2 * day);
  await page.reload();
  await expect(days.nth(4)).toHaveAttribute("data-minutes", "30");
  await expect(days.nth(6)).toHaveAttribute("data-minutes", "0");
  await expect(days.nth(6)).toHaveAttribute("data-today", "true");
});

test("the tiles stack on a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await queueByApi(
    page,
    {
      title: "Articulated dragon with an extremely long name that keeps going and going",
      minutes: 600,
      filaments: [{ type: "PLA Silk Dual Colour Gradient Rainbow", color: "#aabbcc", grams: 900 }],
    },
    5,
  );
  await page.goto("/queue");
  const tiles = ["tile-all-done", "tile-next", "tile-filaments"];
  const boxes = [];
  for (const id of tiles) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box).not.toBeNull();
    boxes.push(box);
  }
  for (const [index, box] of boxes.entries()) {
    const previous = boxes[index - 1];
    if (box && previous) {
      expect(box.x).toBe(previous.x);
      expect(box.y).toBeGreaterThanOrEqual(previous.y + previous.height);
    }
  }
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
});
