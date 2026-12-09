from fastapi import APIRouter

from app.schemas.decision import DecisionObject

router = APIRouter(prefix="/v1/meta", tags=["meta"])


@router.get("/decision-schema")
def decision_schema():
    """JSON Schema of the decision object, so the web app and tests use the same contract."""
    return DecisionObject.model_json_schema()
