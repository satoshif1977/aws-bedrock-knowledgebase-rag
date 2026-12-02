/**
 * クエリ受付の統合層
 *
 * Python 版 lambda/query_handler.py が 1 関数の中でやっている
 * 「サニタイズ → 安全性チェック → 検証 → 正規化 → 構造化ログ」を、
 * TypeScript 側でも 1 本の関数にまとめる。
 *
 * これまで client_ts/ は sanitize.ts（入力の無害化）・rag-client.ts（検証と正規化）・
 * logger.ts（構造化ログ）が揃っていながら、3 つを束ねる呼び出し元が無く、
 * logger.ts はどこからも import されていなかった。本モジュールがその接合点になる。
 *
 * 設計上の約束:
 *   - クエリ本文はログに出さない（文字数と検出理由だけを残す）。
 *     ユーザー入力そのものを CloudWatch Logs へ流すと、後から消せない。
 *   - ロガーは注入できる。省略時は LOG_LEVEL からの既定ロガーを使う。
 *   - AWS API は呼ばない。副作用はログ出力のみなので、完全にテストできる。
 */

import { sanitizeAndCheck } from "./sanitize";
import { normalizeRequest, validateRequest } from "./rag-client";
import { createLoggerFromEnv, type Logger } from "./logger";
import type { QueryRequest } from "./types";

// ── 型 ───────────────────────────────────────────────────────

/** normalizeRequest() の戻り値。rag-client.ts 側の定義に追従させる。 */
export type NormalizedQueryRequest = ReturnType<typeof normalizeRequest>;

/**
 * 受付の結果。どの段で止まったかを 1 語で表す。
 *   ok      … 下流（Bedrock 呼び出し）へ渡してよい
 *   unsafe  … サニタイズ後も安全性チェックに引っかかった
 *   invalid … 安全ではあるが、リクエストの形が不正
 */
export type PrepareQueryOutcome = "ok" | "unsafe" | "invalid";

export interface PreparedQuery {
  outcome: PrepareQueryOutcome;
  /** outcome が "ok" のときだけ値が入る */
  request: NormalizedQueryRequest | null;
  /** サニタイズ後のクエリ。拒否時も調査できるよう常に返す */
  sanitized: string;
  /** サニタイズで変更が入ったか */
  wasModified: boolean;
  /** サニタイズの警告（制御文字の除去など） */
  warnings: string[];
  /** 安全性チェックで引っかかった理由 */
  reasons: string[];
  /** リクエスト検証のエラー */
  errors: string[];
}

export interface PrepareQueryOptions {
  /** 省略時は createLoggerFromEnv() で組み立てる */
  logger?: Logger;
  /** 指定すると logger.child({ requestId }) で全ログに付与する */
  requestId?: string;
}

// ── 本体 ─────────────────────────────────────────────────────

/**
 * クエリを受け付けてよいか判定し、通ったものだけ正規化して返す。
 *
 * 使用例:
 *   const prepared = prepareQuery({ query: userInput }, { requestId });
 *   if (prepared.outcome !== "ok") return reject(prepared);
 *   const answer = await callBedrock(prepared.request);
 */
export function prepareQuery(
  req: QueryRequest,
  options: PrepareQueryOptions = {},
): PreparedQuery {
  const baseLogger = options.logger ?? createLoggerFromEnv();
  const logger =
    options.requestId === undefined
      ? baseLogger
      : baseLogger.child({ requestId: options.requestId });

  // ① サニタイズ + 安全性チェック
  const checked = sanitizeAndCheck(req.query);
  const { sanitized, wasModified, warnings, safety } = checked;

  if (wasModified) {
    // 正規化が入ったこと自体は異常ではないが、頻発するなら入力経路を疑う材料になる
    logger.info("クエリを正規化しました", {
      queryLength: sanitized.length,
      warnings,
    });
  }

  if (!safety.safe) {
    logger.warn("安全性チェックによりクエリを拒否しました", {
      queryLength: sanitized.length,
      reasons: safety.reasons,
    });
    return {
      outcome: "unsafe",
      request: null,
      sanitized,
      wasModified,
      warnings,
      reasons: safety.reasons,
      errors: [],
    };
  }

  // ② リクエスト検証（query はサニタイズ後の値で判定する）
  const candidate: QueryRequest = { ...req, query: sanitized };
  const validation = validateRequest(candidate);

  if (!validation.valid) {
    logger.warn("リクエストの検証に失敗しました", {
      queryLength: sanitized.length,
      errors: validation.errors,
    });
    return {
      outcome: "invalid",
      request: null,
      sanitized,
      wasModified,
      warnings,
      reasons: [],
      errors: validation.errors,
    };
  }

  // ③ 正規化して受理
  const request = normalizeRequest(candidate);

  logger.info("クエリを受け付けました", {
    queryLength: request.query.length,
    numResults: request.numResults,
    mode: request.mode,
    hasFilter: request.filter !== undefined && request.filter !== null,
    // ★"hasSession" にはできない。logger の機密キー判定は部分一致で、
    //   "session" を含むキーは値ごと [REDACTED] に伏せられる（テストで検出）。
    continuesConversation: request.sessionId !== undefined,
  });

  return {
    outcome: "ok",
    request,
    sanitized,
    wasModified,
    warnings,
    reasons: [],
    errors: [],
  };
}

/** outcome から HTTP ステータスへ写す。API Gateway 前段で使う想定。 */
export function outcomeToStatusCode(outcome: PrepareQueryOutcome): number {
  switch (outcome) {
    case "ok":
      return 200;
    case "unsafe":
      return 403;
    case "invalid":
      return 400;
  }
}

/** 拒否理由を 1 本の文字列にまとめる。クライアントへ返す body 用。 */
export function describeRejection(prepared: PreparedQuery): string {
  if (prepared.outcome === "ok") return "";
  const detail = prepared.outcome === "unsafe" ? prepared.reasons : prepared.errors;
  return detail.length === 0 ? "クエリを受け付けられませんでした" : detail.join(" / ");
}
