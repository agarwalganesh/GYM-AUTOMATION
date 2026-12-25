from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import Base, engine
from app.routers import gyms, members, n8n_internal, webhooks


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="VyayamOS Multi-Tenant Gym CRM API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(gyms.router)
app.include_router(members.router)
app.include_router(webhooks.router)
app.include_router(n8n_internal.router)


@app.get("/health")
def health():
    return {"status": "ok"}
