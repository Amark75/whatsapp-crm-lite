/** Validate req.body / req.query / req.params against a Zod schema. */
const validate = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) return next(result.error); // handled in errorHandler
  req[source] = result.data;
  return next();
};

module.exports = { validate };
