import { expect, test } from "bun:test";
import { acEntityId, targetTemperature } from "../src/ac-brands.ts";
import {
  readAirConditioner,
  setAirConditionerState,
  setAirConditionerTemperature,
} from "../src/ac-client.ts";
import type { AcDialConfig } from "../src/ac-config.ts";

const entity = acEntityId("climate.study_ac");
if (!entity.ok) throw new Error("test-ac-entity");

const config: AcDialConfig = {
  homeAssistantUrl: "http://ha.example:8123",
  tokenReference: "op://example-vault/example-item/credential",
  tokenWrapper: "/example/bin/with-one-password-token",
  roomName: "Study",
  airConditioner: entity.value,
};

function stubFetch(
  handler: (url: string, init: RequestInit) => Response,
): (url: string, init: RequestInit) => Promise<Response> {
  return (url, init) => Promise.resolve(handler(url, init));
}

test("readAirConditioner parses cooling state with target_temp_step and defaults step to 1 when absent", async () => {
  const withStep = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() =>
      Response.json({
        state: "cool",
        attributes: { temperature: 22.5, max_temp: 30, target_temp_step: 0.5 },
      }),
    ),
  );
  expect(withStep).toEqual({
    ok: true,
    output: {
      roomName: "Study",
      mode: "cool",
      targetTemperature: 22.5,
      maxTemperature: 30,
      temperatureStep: 0.5,
    },
  });

  const withoutStep = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() =>
      Response.json({
        state: "off",
        attributes: { max_temp: 28 },
      }),
    ),
  );
  expect(withoutStep).toEqual({
    ok: true,
    output: {
      roomName: "Study",
      mode: "off",
      maxTemperature: 28,
      temperatureStep: 1,
    },
  });
});

test("readAirConditioner refuses unsupported modes and invalid max_temp", async () => {
  const heat = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() =>
      Response.json({
        state: "heat",
        attributes: { temperature: 22, max_temp: 30 },
      }),
    ),
  );
  expect(heat).toEqual({ ok: false, kind: "refused" });

  const lowMax = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() =>
      Response.json({
        state: "cool",
        attributes: { temperature: 15, max_temp: 15 },
      }),
    ),
  );
  expect(lowMax).toEqual({ ok: false, kind: "refused" });
});

test("an aborted signal before a follow-up Home Assistant request means that request is never started", async () => {
  const controller = new AbortController();
  const requests: Array<{ readonly url: string; readonly method: string }> = [];
  const fakeFetch = stubFetch((url, init) => {
    requests.push({
      url,
      method: init.method ?? "GET",
    });
    controller.abort();
    return Response.json([]);
  });

  const modeResult = await setAirConditionerState(
    config,
    "tok",
    "cool",
    controller.signal,
    fakeFetch,
  );
  expect(modeResult).toEqual({ ok: false, kind: "unreachable" });
  expect(requests).toEqual([
    {
      url: "http://ha.example:8123/api/services/climate/set_hvac_mode",
      method: "POST",
    },
  ]);

  const secondController = new AbortController();
  const tempRequests: Array<{ readonly url: string; readonly method: string }> =
    [];
  const tempFetch = stubFetch((url, init) => {
    tempRequests.push({
      url,
      method: init.method ?? "GET",
    });
    secondController.abort();
    return Response.json([]);
  });
  const target = targetTemperature(22);
  if (!target.ok) throw new Error("test-target");

  const tempResult = await setAirConditionerTemperature(
    config,
    "tok",
    target.value,
    secondController.signal,
    tempFetch,
  );
  expect(tempResult).toEqual({ ok: false, kind: "unreachable" });
  expect(tempRequests).toEqual([
    {
      url: "http://ha.example:8123/api/services/climate/set_temperature",
      method: "POST",
    },
  ]);
});

test("an already-aborted signal before the first request never calls fetch", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const fakeFetch = stubFetch(() => {
    calls += 1;
    return Response.json({});
  });

  const read = await readAirConditioner(
    config,
    "tok",
    controller.signal,
    fakeFetch,
  );
  expect(read).toEqual({ ok: false, kind: "unreachable" });
  expect(calls).toBe(0);
});

test("readAirConditioner refuses a response containing invalid UTF-8 bytes", async () => {
  const encoder = new TextEncoder();
  const prefix = encoder.encode(
    '{"state":"off","attributes":{"max_temp":28,"friendly_name":"AC',
  );
  const suffix = encoder.encode('"}}');
  const bytes = new Uint8Array([...prefix, 0xff, ...suffix]);

  const result = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() => new Response(bytes, { status: 200 })),
  );
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected-refusal");
  expect(result.kind).toBe("refused");
  expect(result.cause).toBeInstanceOf(TypeError);
});

test("readAirConditioner accepts a response starting with one UTF-8 byte-order mark", async () => {
  const body = new TextEncoder().encode(
    '{"state":"cool","attributes":{"temperature":22,"max_temp":30,"target_temp_step":0.5}}',
  );
  const bomBody = new Uint8Array([0xef, 0xbb, 0xbf, ...body]);
  const plainResult = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() => new Response(body, { status: 200 })),
  );
  const bomResult = await readAirConditioner(
    config,
    "tok",
    new AbortController().signal,
    stubFetch(() => new Response(bomBody, { status: 200 })),
  );
  expect(bomResult).toEqual(plainResult);
  expect(bomResult).toEqual({
    ok: true,
    output: {
      roomName: "Study",
      mode: "cool",
      targetTemperature: 22,
      maxTemperature: 30,
      temperatureStep: 0.5,
    },
  });
});
