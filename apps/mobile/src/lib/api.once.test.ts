import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { api, ApiClientError } from "./api";

jest.mock("@react-native-async-storage/async-storage", () => jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("axios", () => {
  const instances: unknown[] = [];
  return { __instances: instances, create: () => {
    const handlers: Record<string, (value: unknown) => unknown> = {};
    const instance = { handlers, post: jest.fn(), get: jest.fn(), patch: jest.fn(), delete: jest.fn(), request: jest.fn(), interceptors: {
      request: { use: (success: (value: unknown) => unknown) => { handlers.request = success; } },
      response: { use: (_success: unknown, error: (value: unknown) => unknown) => { handlers.error = error; } },
    } };
    instances.push(instance); return instance;
  } };
});
type MockClient = { post: jest.Mock; request: jest.Mock; handlers: { request: (value: unknown) => Promise<Record<string, unknown>>; error: (value: unknown) => Promise<unknown> } };
const clients = (jest.requireMock("axios") as { __instances: MockClient[] }).__instances;
beforeEach(async () => {
  jest.clearAllMocks(); await AsyncStorage.clear();
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue("fixture-account-token");
  clients[0].post.mockImplementation(async (url: string, _body: unknown, config: Record<string, unknown>) => {
    await clients[0].handlers.request({ ...config, url });
    return { data: { success: true, data: { id: "confirmed-message" } } };
  });
});
it("pins auth for exactly one text command and rejects auth errors without refresh replay", async () => {
  clients[0].post.mockImplementationOnce(async (url: string, _body: unknown, config: Record<string, unknown>) => {
    const prepared = await clients[0].handlers.request({ ...config, url });
    expect(prepared.headers).toEqual({ Authorization: "Bearer fixture-account-token" });
    return clients[0].handlers.error({ config: prepared, response: { status: 401, data: { error: { code: "TOKEN_EXPIRED", message: "Sign in again" } } } });
  });
  await expect(api.postOnce("/api/v1/conversations/chat/messages", { body: "Only once" }, () => true)).rejects.toMatchObject({ status: 401, code: "TOKEN_EXPIRED" });
  expect(clients[0].post).toHaveBeenCalledTimes(1);
  expect(clients[0].request).not.toHaveBeenCalled();
  expect(clients[1].post).not.toHaveBeenCalled();
});
it("checks the account after asynchronous token retrieval before dispatch", async () => {
  let release!: (value: string) => void;
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const read = jest.spyOn(SecureStore, "getItemAsync").mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; started(); }));
  let current = true;
  const request = api.postOnce("/api/v1/conversations/chat/messages", { body: "Old account" }, () => current);
  await reading;
  current = false; release("old-account-token");
  await expect(request).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" });
  expect(clients[0].post).not.toHaveBeenCalled(); read.mockRestore();
});
it("rechecks the account in the request interceptor and preserves its not-dispatched error", async () => {
  const error = new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
  await expect(clients[0].handlers.request({ _nexaFlowIsCurrent: () => false, headers: {} })).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" });
  await expect(clients[0].handlers.error(error)).rejects.toBe(error);
});
