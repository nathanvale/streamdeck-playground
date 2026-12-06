import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { testFolder } from "./test-folder.ts";

type FakeLight = {
  state: "on" | "off";
  brightness: number;
};

type FakeClimate = {
  state: "cool" | "off";
  temperature: number;
  maxTemp: number;
  targetTempStep?: number;
};

type TurnOnCall = {
  readonly entity_id: unknown;
  readonly brightness_pct: unknown;
};

type TurnOffCall = {
  readonly entity_id: unknown;
};

type HvacModeCall = {
  readonly entity_id: unknown;
  readonly hvac_mode: unknown;
};

type SetTemperatureCall = {
  readonly entity_id: unknown;
  readonly temperature: unknown;
};

export type FakeHomeAssistant = {
  readonly url: string;
  readonly lights: Map<string, FakeLight>;
  readonly climates: Map<string, FakeClimate>;
  readonly authHeaders: string[];
  readonly turnOnCalls: TurnOnCall[];
  readonly turnOnPayloads: unknown[];
  readonly turnOffCalls: TurnOffCall[];
  readonly hvacModeCalls: HvacModeCall[];
  readonly setTemperatureCalls: SetTemperatureCall[];
  setFailStatus: (status: number | undefined) => void;
  setSilentTurnOn: (silent: boolean) => void;
  close: () => void;
};

function handleGetState(
  lights: Map<string, FakeLight>,
  climates: Map<string, FakeClimate>,
  pathname: string,
): Response {
  const entityId = decodeURIComponent(pathname.slice("/api/states/".length));
  const found = lights.get(entityId);
  if (found) {
    return Response.json({
      entity_id: entityId,
      state: found.state,
      attributes: found.state === "on" ? { brightness: found.brightness } : {},
    });
  }
  const climate = climates.get(entityId);
  if (climate) {
    return Response.json({
      entity_id: entityId,
      state: climate.state,
      attributes: {
        temperature: climate.temperature,
        max_temp: climate.maxTemp,
        ...(climate.targetTempStep === undefined
          ? {}
          : { target_temp_step: climate.targetTempStep }),
      },
    });
  }
  return new Response(JSON.stringify({ message: "not found" }), {
    status: 404,
    headers: { "content-type": "application/json" },
  });
}

function collectEntityIds(raw: unknown): string[] {
  const ids: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") ids.push(item);
    }
  } else if (typeof raw === "string") {
    ids.push(raw);
  }
  return ids;
}

async function handleTurnOn(
  lights: Map<string, FakeLight>,
  turnOnCalls: TurnOnCall[],
  turnOnPayloads: unknown[],
  request: Request,
): Promise<Response> {
  const body: unknown = await request.json();
  const isObj = typeof body === "object" && body !== null;
  const entityId: unknown = isObj ? Reflect.get(body, "entity_id") : undefined;
  const pct: unknown = isObj ? Reflect.get(body, "brightness_pct") : undefined;
  turnOnCalls.push({ entity_id: entityId, brightness_pct: pct });
  turnOnPayloads.push(body);
  if (typeof pct === "number") {
    const scaled = Math.round((pct / 100) * 255);
    for (const id of collectEntityIds(entityId)) {
      lights.set(id, { state: "on", brightness: scaled });
    }
  } else {
    for (const id of collectEntityIds(entityId)) {
      const existing = lights.get(id);
      lights.set(id, {
        state: "on",
        brightness: existing?.brightness ?? 255,
      });
    }
  }
  return Response.json([]);
}

async function handleTurnOff(
  lights: Map<string, FakeLight>,
  turnOffCalls: TurnOffCall[],
  request: Request,
): Promise<Response> {
  const body: unknown = await request.json();
  const isObj = typeof body === "object" && body !== null;
  const entityId: unknown = isObj ? Reflect.get(body, "entity_id") : undefined;
  turnOffCalls.push({ entity_id: entityId });
  for (const id of collectEntityIds(entityId)) {
    const existing = lights.get(id);
    lights.set(id, {
      state: "off",
      brightness: existing?.brightness ?? 0,
    });
  }
  return Response.json([]);
}

async function handleSetHvacMode(
  climates: Map<string, FakeClimate>,
  hvacModeCalls: HvacModeCall[],
  request: Request,
): Promise<Response> {
  const body: unknown = await request.json();
  const isObj = typeof body === "object" && body !== null;
  const entityId: unknown = isObj ? Reflect.get(body, "entity_id") : undefined;
  const hvacMode: unknown = isObj ? Reflect.get(body, "hvac_mode") : undefined;
  hvacModeCalls.push({ entity_id: entityId, hvac_mode: hvacMode });
  if (hvacMode === "cool" || hvacMode === "off") {
    for (const id of collectEntityIds(entityId)) {
      const existing = climates.get(id);
      if (existing) {
        climates.set(id, { ...existing, state: hvacMode });
      }
    }
  }
  return Response.json([]);
}

async function handleSetTemperature(
  climates: Map<string, FakeClimate>,
  setTemperatureCalls: SetTemperatureCall[],
  request: Request,
): Promise<Response> {
  const body: unknown = await request.json();
  const isObj = typeof body === "object" && body !== null;
  const entityId: unknown = isObj ? Reflect.get(body, "entity_id") : undefined;
  const temperature: unknown = isObj
    ? Reflect.get(body, "temperature")
    : undefined;
  setTemperatureCalls.push({ entity_id: entityId, temperature });
  if (typeof temperature === "number") {
    for (const id of collectEntityIds(entityId)) {
      const existing = climates.get(id);
      if (existing) {
        climates.set(id, { ...existing, temperature });
      }
    }
  }
  return Response.json([]);
}

export function startFakeHomeAssistant(
  initial: Record<string, FakeLight>,
  initialClimate: Record<string, FakeClimate> = {},
): FakeHomeAssistant {
  const lights = new Map<string, FakeLight>(Object.entries(initial));
  const climates = new Map<string, FakeClimate>(Object.entries(initialClimate));
  const authHeaders: string[] = [];
  const turnOnCalls: TurnOnCall[] = [];
  const turnOnPayloads: unknown[] = [];
  const turnOffCalls: TurnOffCall[] = [];
  const hvacModeCalls: HvacModeCall[] = [];
  const setTemperatureCalls: SetTemperatureCall[] = [];
  let failStatus: number | undefined;
  let silentTurnOn = false;

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const auth = request.headers.get("authorization");
      if (auth !== null) authHeaders.push(auth);
      if (failStatus !== undefined) {
        return new Response(JSON.stringify({ message: "refused" }), {
          status: failStatus,
          headers: { "content-type": "application/json" },
        });
      }
      const pathname = new URL(request.url).pathname;
      if (request.method === "GET" && pathname.startsWith("/api/states/")) {
        return handleGetState(lights, climates, pathname);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/services/light/turn_on"
      ) {
        if (silentTurnOn) return new Promise<Response>(() => {});
        return handleTurnOn(lights, turnOnCalls, turnOnPayloads, request);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/services/light/turn_off"
      ) {
        if (silentTurnOn) return new Promise<Response>(() => {});
        return handleTurnOff(lights, turnOffCalls, request);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/services/climate/set_hvac_mode"
      ) {
        if (silentTurnOn) return new Promise<Response>(() => {});
        return handleSetHvacMode(climates, hvacModeCalls, request);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/services/climate/set_temperature"
      ) {
        if (silentTurnOn) return new Promise<Response>(() => {});
        return handleSetTemperature(climates, setTemperatureCalls, request);
      }
      return new Response("not found", { status: 404 });
    },
  });

  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    lights,
    climates,
    authHeaders,
    turnOnCalls,
    turnOnPayloads,
    turnOffCalls,
    hvacModeCalls,
    setTemperatureCalls,
    setFailStatus: (status) => {
      failStatus = status;
    },
    setSilentTurnOn: (silent) => {
      silentTurnOn = silent;
    },
    close: () => {
      void server.stop(true);
    },
  };
}

export function closedPortUrl(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("no-ephemeral-port"));
        return;
      }
      const port = address.port;
      server.close(() => {
        resolve(`http://127.0.0.1:${String(port)}`);
      });
    });
  });
}

export function makeFakeWrapper(folder: string, scriptBody: string): string {
  const path = join(folder, "with-one-password-token");
  writeFileSync(path, `#!/bin/sh\n${scriptBody}\n`);
  chmodSync(path, 0o700);
  return path;
}

export function writeLightSetting(
  configHome: string,
  setting: unknown,
  rawText?: string,
): string {
  const dir = join(configHome, "my-agent-dojo", "streamdeck-playground");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "light-dial.json");
  writeFileSync(file, rawText ?? JSON.stringify(setting), { mode: 0o600 });
  return file;
}

export async function invokeCli(
  cliPath: string,
  env: Readonly<Record<string, string>>,
  ...argv: string[]
) {
  const cwd = testFolder("light-cwd-");
  try {
    const child = Bun.spawn([process.execPath, "run", cliPath, ...argv], {
      cwd,
      env: {
        PATH: process.env.PATH ?? "",
        ...env,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { exitCode, stdout, stderr };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function parseEnvelope(stdout: string): {
  readonly commandIdentity: unknown;
  readonly causeCode: unknown;
  readonly outcome: unknown;
  readonly data: unknown;
  readonly repairAction: unknown;
  readonly message: unknown;
  readonly transactionState: unknown;
  readonly effects: unknown;
  readonly handoff: unknown;
} {
  const parsed: unknown = JSON.parse(stdout);
  const result: unknown =
    typeof parsed === "object" && parsed !== null
      ? Reflect.get(parsed, "result")
      : null;
  if (typeof result !== "object" || result === null) {
    throw new Error(`missing result in envelope: ${stdout}`);
  }
  return {
    commandIdentity: Reflect.get(result, "commandIdentity"),
    causeCode: Reflect.get(result, "causeCode"),
    outcome: Reflect.get(result, "outcome"),
    data: Reflect.get(result, "data"),
    repairAction: Reflect.get(result, "repairAction"),
    message:
      typeof parsed === "object" && parsed !== null
        ? Reflect.get(parsed, "message")
        : undefined,
    transactionState: Reflect.get(result, "transactionState"),
    effects: Reflect.get(result, "effects"),
    handoff: Reflect.get(result, "handoff"),
  };
}
