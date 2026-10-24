import { ZodError } from "zod";

export const validate = (schemas) => (req, res, next) => {
  try {
    if (schemas.body) {
      req.body = schemas.body.parse(req.body ?? {});
    }
    if (schemas.query) {
      req.validatedQuery = schemas.query.parse(req.query ?? {});
    }
    if (schemas.params) {
      req.params = schemas.params.parse(req.params ?? {});
    }
    next();
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues
        .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
        .join("; ");
      res.status(400);
      return next(new Error(`Invalid request: ${message}`));
    }
    next(error);
  }
};
