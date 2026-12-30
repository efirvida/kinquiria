/**
 * The person signs in to the account of a connector (ADR-0116): its page opens in their browser, and when they finish, the
 * browser comes back to an address of this computer that is there only for that. The password is never seen here; what the
 * service gives instead of it is kept with the keys.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { refusal } from "./errors.js";

/** The page waits for a person, who may have to look for their telephone. */
const WAIT_MS = 10 * 60_000;
const PATH = "/signed-in";

/** It asks the person to sign in. */
export class NeedsSignIn extends Error {}

/** What is kept of an account. */
export interface Account {
  readonly redirect: string;
  readonly client?: StoredOAuthClientInformation;
  readonly tokens?: StoredOAuthTokens;
  readonly discovery?: OAuthDiscoveryState;
}

export interface AccountHolder extends OAuthClientProvider {
  /** The page that the service asked to open, when it did. */
  page(): URL | undefined;
  readonly nonce: string;
  kept(): Account;
}

export function accountHolder(
  account: Account,
  /** It changes by itself when the service renews what it gave. */
  save: (account: Account) => void = () => undefined,
): AccountHolder {
  let now = account;
  let page: URL | undefined;
  let verifier = "";
  const nonce = randomUUID();
  const change = (more: Partial<Account>) => {
    now = { ...now, ...more };
    save(now);
  };
  return {
    nonce,
    page: () => page,
    kept: () => now,
    redirectUrl: account.redirect,
    clientMetadata: {
      client_name: "Kinquiria",
      redirect_uris: [account.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
    },
    state: () => nonce,
    clientInformation: () => now.client,
    saveClientInformation: (client) => change({ client }),
    tokens: () => now.tokens,
    saveTokens: (tokens) => change({ tokens }),
    discoveryState: () => now.discovery,
    saveDiscoveryState: (discovery) => change({ discovery }),
    redirectToAuthorization(url) {
      page = url;
    },
    saveCodeVerifier(code) {
      verifier = code;
    },
    codeVerifier: () => verifier,
    sdkLogger: {},
  };
}

/** Waits at an address of this computer for the browser to come back, once. */
export async function waitForBrowser() {
  let come: (params: URLSearchParams) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const back = new Promise<URLSearchParams>((resolve, reject) => {
    come = resolve;
    fail = reject;
  });
  back.catch(() => undefined);
  let nonce: string | undefined;
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://127.0.0.1");
    // Another page of the browser can call this address too: only the one that was opened knows the word.
    const ours = pathname === PATH && nonce !== undefined && searchParams.get("state") === nonce;
    response.writeHead(ours ? 200 : 404, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'",
      connection: "close",
    });
    response.end(
      ours
        ? '<!doctype html><meta charset="utf-8"><title>Kinquiria</title><p>You can close this page and go back to Kinquiria.</p>'
        : "",
    );
    if (ours) come(searchParams);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const late = setTimeout(
    () => fail(refusal("rejected", "The page to sign in was not finished in time. Try it again.")),
    WAIT_MS,
  );
  late.unref();
  return {
    redirect: `http://127.0.0.1:${(server.address() as AddressInfo).port}${PATH}`,
    expect(word: string) {
      nonce = word;
    },
    back,
    close() {
      clearTimeout(late);
      fail(new Error("closed"));
      server.close();
    },
  };
}
