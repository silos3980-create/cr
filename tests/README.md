# Backend and collection extension checks

The new UI tests are run by `python tests/browser_smoke.py`, along with the existing battle table checks. Worker tests run in a browser using Web Fetch API mocks: no Cloudflare account or actual tokens required. They validate handler routing, CORS, input, redacted failures, caching, and rate-limiter binding integration. Cloudflare edge networking and dashboard deployment must still be verified after deployment.
