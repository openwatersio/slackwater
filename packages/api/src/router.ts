import { json, Router, type RequestHandler, type ErrorRequestHandler } from "express";
import { StationWithdrawnError } from "slackwater";

export interface RouterOptions {
  /** Extra middleware run before the routes, e.g. OpenAPI validation in tests. */
  middleware?: RequestHandler[];
}

interface Spec {
  info: { title: string; version: string };
}

/**
 * A router for one route group: JSON parsing, `/` and `/openapi.json` for its
 * spec, the routes `define` adds, and an error handler that formats
 * `{ message, errors }` with the error's `status`, or 410 and the
 * reasons for a station the database has withdrawn.
 */
export function createApiRouter(
  loadSpec: () => Promise<Spec>,
  { middleware = [] }: RouterOptions,
  define: (router: Router) => void,
) {
  const router = Router();

  router.use(json());

  // Extra middleware runs in front of the error handler below, so its rejections are formatted too.
  for (const handler of middleware) router.use(handler);

  router.get("/", async (req, res) => {
    const spec = await loadSpec();
    res.json({
      name: spec.info.title,
      version: spec.info.version,
      docs: `${req.baseUrl}/openapi.json`,
    });
  });

  router.get("/openapi.json", async (req, res) => {
    res.json({ ...(await loadSpec()), servers: [{ url: req.baseUrl || "/" }] });
  });

  define(router);

  router.use(((err, _req, res, _next) => {
    const message = err.message ?? "Unknown error";
    // The database still holds a withdrawn station's record, so say it's gone and why.
    if (err instanceof StationWithdrawnError) {
      const { reason, issues, redundant } = err;
      return res.status(410).json({ message, reason, issues, redundant });
    }

    res.status(err.status ?? 500).json({ message, errors: err.errors });
  }) satisfies ErrorRequestHandler);

  return router;
}
