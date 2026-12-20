from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status

from .auth import CurrentUser
from .classifier import ClassifierUnavailableError, InvalidWasteImageError, get_classifier
from .image_uploads import read_photo
from .schemas import WasteClassificationResponse


router = APIRouter(prefix="/api/classify", tags=["waste classification"])


@router.post("", response_model=WasteClassificationResponse)
def classify_photo(
    photo: Annotated[UploadFile, File()],
    user: CurrentUser,
) -> WasteClassificationResponse:
    if user.role != "resident":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only residents can classify a waste photo.",
        )
    contents, _ = read_photo(photo)
    try:
        prediction = get_classifier().predict(contents)
    except InvalidWasteImageError as error:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=str(error),
        ) from error
    except ClassifierUnavailableError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error
    return WasteClassificationResponse(
        predicted_label=prediction.predicted_label,
        waste_category=prediction.waste_category,
        confidence=prediction.confidence,
        model_version=prediction.model_version,
    )
