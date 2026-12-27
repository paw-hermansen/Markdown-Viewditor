/**
 * LMQL keyword lists — the Python surface plus the query operators and
 * constraint functions.
 *
 * Source: LMQL documentation — "Language Reference" (lmql.ai/docs),
 * checked 2026-12-26. Refresh this file (only) when operators or builtins
 * are added or renamed.
 */
export const LMQL_PY_KEYWORDS =
  "def import from return if else for in with as lambda class try except raise while pass yield global nonlocal assert del";

export const LMQL_OPS =
  "query select distribution argmax argmin sample stops at tuple constraint scoring value where";

export const LMQL_BUILTINS =
  "GEN STOPS_AT STOPS_BEFORE STOPS_AFTER LEN ECHO ROUND INT FLOAT REPR";
