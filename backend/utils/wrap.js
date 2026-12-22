/** Wraps an async handler so any thrown error reaches the error middleware. */
module.exports = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    next(err);
  }
};
