"""Loopback API. The model and simulation worker live for one application lifespan."""

import json
import logging
import sqlite3
import tempfile
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse

from . import auth, fleet, reports, service, simulation
from .store import Config, initialize

log = logging.getLogger("uvicorn.error")


def create_app(config=None, predictor=None):
    config = config or Config.environment()

    @asynccontextmanager
    async def lifespan(app):
        model = predictor
        if model is None:
            from ml.predict import Predictor

            model = Predictor()
        state = app.state
        state.config = config
        state.limiter = auth.Limiter()
        state.predictor = model
        threshold = model.metadata["threshold"]
        initialize(config.db, threshold)
        auth.seed_accounts(config)
        with tempfile.TemporaryDirectory(dir=config.home, prefix="tour-") as temp:
            state.tour = Path(temp) / "tour.sqlite"
            if config.demo:
                initialize(state.tour, threshold)
                simulation.seed(state.tour, model)
                simulation.seed(config.db, model)
            state.simulator = simulation.Simulator(config.db, model)
            try:
                yield
            finally:
                state.simulator.close()

    app = FastAPI(title="EquipSense", version="2.0.0", lifespan=lifespan)
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )

    @app.middleware("http")
    async def requests(request: Request, call_next):
        start = time.perf_counter()
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            allowed = {config.web, str(request.base_url).rstrip("/")}
            if origin and origin not in allowed:
                return JSONResponse({"detail": "Origin not permitted"}, 403)
            if int(request.headers.get("content-length") or 0) > 600_000:
                return JSONResponse({"detail": "Payload too large"}, 413)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        log.info(
            json.dumps(
                dict(
                    method=request.method,
                    route=getattr(request.scope.get("route"), "path", "unknown"),
                    status=response.status_code,
                    duration_ms=round(1000 * (time.perf_counter() - start), 2),
                )
            )
        )
        return response

    @app.exception_handler(RequestValidationError)
    async def validation(request, error):
        # Never echo passwords, tokens or submitted payloads in validation errors.
        issues = [{"loc": issue["loc"], "msg": issue["msg"]} for issue in error.errors()]
        return JSONResponse({"detail": issues}, 422)

    @app.exception_handler(sqlite3.IntegrityError)
    async def conflict(request, error):
        return JSONResponse(
            {"detail": "Duplicate identifier, open order or invalid relationship"}, 409
        )

    @app.exception_handler(sqlite3.OperationalError)
    async def operational(request, error):
        if "locked" in str(error):
            return JSONResponse({"detail": "Database busy. Try again."}, 503)
        raise error

    @app.get("/health")
    def health():
        return {
            "status": "ok",
            "version": app.state.predictor.metadata["version"],
            "demo": config.demo,
        }

    @app.get("/api/model/metrics")
    def metrics():
        return app.state.predictor.metrics

    @app.get("/api/model/metadata")
    def metadata():
        return app.state.predictor.metadata

    for module in (auth, fleet, service, simulation, reports):
        app.include_router(module.router)
    return app


app = create_app()
