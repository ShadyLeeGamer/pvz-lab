// Checks the local API against the real game, sitting at the title screen.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchGame, readGameConfig, type RunningGame } from "../../src/game-process.ts";

async function getJson(url: string): Promise<{ status: number; body: any }> {
  const response = await fetch(url);
  expect(response.headers.get("content-type")).toContain("application/json");
  return { status: response.status, body: await response.json() };
}

describe("local API (launches the game; needs agent/.env)", () => {
  let game: RunningGame | undefined;

  beforeAll(async () => {
    game = await launchGame(readGameConfig());
  });

  afterAll(async () => {
    await game?.stop();
  });

  it("reports health and the build", async () => {
    const { status, body } = await getJson(`${game!.baseUrl}/health`);
    expect(status).toBe(200);
    expect(body.apiVersion).toBe(2);
    expect(body.ok).toBe(true);
    expect(body.build.commit).toMatch(/^[0-9a-f]{7,}/);
    // The launcher waits for this, because a game still loading can be too busy to pick requests up.
    expect(body.loaded).toBe(true);
  });

  it("returns the plants' view by default, with no board outside a level", async () => {
    // The first snapshot arrives with the first game tick.
    await expect.poll(async () => (await getJson(`${game!.baseUrl}/state`)).status, { timeout: 10_000 }).toBe(200);
    const { body } = await getJson(`${game!.baseUrl}/state`);
    expect(body.view).toBe("plants");
    expect(["loading", "menu"]).toContain(body.scene);
    expect(body.board).toBeNull();
  });

  it("returns the full view when asked", async () => {
    const { status, body } = await getJson(`${game!.baseUrl}/state?view=full`);
    expect(status).toBe(200);
    expect(body.view).toBe("full");
  });

  it("rejects an unknown view", async () => {
    const { status, body } = await getJson(`${game!.baseUrl}/state?view=everything`);
    expect(status).toBe(400);
    expect(body.error.code).toBe("bad_view");
  });

  it("answers unknown routes with a JSON 404", async () => {
    const { status, body } = await getJson(`${game!.baseUrl}/nope`);
    expect(status).toBe(404);
    expect(body.error.code).toBe("not_found");
  });

  it("keeps time moving", async () => {
    const before = (await getJson(`${game!.baseUrl}/state`)).body.appTicks;
    await new Promise((resolve) => setTimeout(resolve, 500));
    const after = (await getJson(`${game!.baseUrl}/state`)).body.appTicks;
    expect(after).toBeGreaterThan(before);
  });

  it("runs at normal speed when nothing has called the API", async () => {
    const { body } = await getJson(`${game!.baseUrl}/state`);
    expect(body.clock).toEqual({ state: "running", speed: 1 });
    expect(body.dialogOpen).toBe(false);
    expect(body.minimized).toBe(false);
    // These tests run the game with its window hidden (D67), and it plays on: the ticks counted above, and
    // every other end-to-end test, run with it hidden.
    expect(body.hidden).toBe(true);
  });

  it("rejects a malformed request with 400 and says what's wrong", async () => {
    const response = await fetch(`${game!.baseUrl}/actions`, { method: "POST", body: '{"type":"placePlant","slot":0}' });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual({ code: "bad_request", message: '"col" is missing' });
  });

  it("refuses actions while no level is being played", async () => {
    const response = await fetch(`${game!.baseUrl}/actions`, { method: "POST", body: '{"type":"collectSun"}' });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("not_playing");
  });
});
