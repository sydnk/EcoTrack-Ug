import hashlib
import threading
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from pathlib import Path

from .config import get_settings


# Keep this order aligned with class_names from image_dataset_from_directory.
MODEL_LABELS = (
    "Cardboard",
    "Food Organics",
    "Glass",
    "Metal",
    "Miscellaneous Trash",
    "Paper",
    "Plastic",
    "Textile Trash",
    "Vegetation",
)
LABEL_CATEGORIES = {
    "Cardboard": "paper",
    "Food Organics": "organic",
    "Glass": "glass",
    "Metal": "metal",
    "Miscellaneous Trash": "mixed",
    "Paper": "paper",
    "Plastic": "plastic",
    "Textile Trash": "textile",
    "Vegetation": "organic",
}
INPUT_SIZE = (224, 224)
MAX_IMAGE_PIXELS = 40_000_000


class ClassifierUnavailableError(RuntimeError):
    pass


class InvalidWasteImageError(ValueError):
    pass


@dataclass(frozen=True)
class WastePrediction:
    predicted_label: str
    waste_category: str
    confidence: float
    model_version: str


class WasteClassifier:
    def __init__(self, model_path: Path) -> None:
        if not model_path.is_file():
            raise ClassifierUnavailableError(f"The waste model was not found at {model_path}.")
        try:
            from ai_edge_litert.interpreter import Interpreter
        except ImportError as error:
            raise ClassifierUnavailableError(
                "LiteRT is not installed. Use the supported Python 3.14 backend environment."
            ) from error

        try:
            self.interpreter = Interpreter(model_path=str(model_path), num_threads=2)
            self.interpreter.allocate_tensors()
            inputs = self.interpreter.get_input_details()
            outputs = self.interpreter.get_output_details()
        except (RuntimeError, ValueError) as error:
            raise ClassifierUnavailableError("The waste model could not be loaded.") from error

        if len(inputs) != 1 or len(outputs) != 1:
            raise ClassifierUnavailableError("The waste model must have one input and one output.")
        if tuple(int(dimension) for dimension in inputs[0]["shape"]) != (1, 224, 224, 3):
            raise ClassifierUnavailableError("The waste model input must be 1×224×224 RGB.")
        if int(outputs[0]["shape"][-1]) != len(MODEL_LABELS):
            raise ClassifierUnavailableError(
                "The waste model output does not match the configured nine class labels."
            )

        self.input_detail = inputs[0]
        self.output_detail = outputs[0]
        self._lock = threading.Lock()
        try:
            digest = hashlib.sha256(model_path.read_bytes()).hexdigest()
        except OSError as error:
            raise ClassifierUnavailableError("The waste model file could not be read.") from error
        self.model_version = f"sha256:{digest}"

    def predict(self, contents: bytes) -> WastePrediction:
        try:
            import numpy as np
            from PIL import Image, UnidentifiedImageError
        except ImportError as error:
            raise ClassifierUnavailableError(
                "NumPy and Pillow are required to prepare waste photos for the model."
            ) from error

        try:
            with Image.open(BytesIO(contents)) as image:
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise InvalidWasteImageError("The photo dimensions are too large to classify.")
                pixels = np.asarray(
                    image.convert("RGB").resize(INPUT_SIZE, Image.Resampling.BILINEAR),
                    dtype=np.float32,
                )
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
            raise InvalidWasteImageError("The uploaded photo could not be decoded.") from error

        batch = pixels[np.newaxis, ...]
        input_dtype = self.input_detail["dtype"]
        if np.issubdtype(input_dtype, np.floating):
            model_input = batch.astype(input_dtype, copy=False)
        else:
            scale, zero_point = self.input_detail.get("quantization", (0.0, 0))
            if not scale:
                raise ClassifierUnavailableError("The model input quantization is invalid.")
            limits = np.iinfo(input_dtype)
            model_input = np.clip(
                np.rint(batch / scale + zero_point),
                limits.min,
                limits.max,
            ).astype(input_dtype)

        try:
            with self._lock:
                self.interpreter.set_tensor(self.input_detail["index"], model_input)
                self.interpreter.invoke()
                output = self.interpreter.get_tensor(self.output_detail["index"])
        except (RuntimeError, ValueError) as error:
            raise ClassifierUnavailableError("The waste model could not classify this photo.") from error

        output_dtype = self.output_detail["dtype"]
        if np.issubdtype(output_dtype, np.integer):
            scale, zero_point = self.output_detail.get("quantization", (0.0, 0))
            if not scale:
                raise ClassifierUnavailableError("The model output quantization is invalid.")
            output = (output.astype(np.float32) - zero_point) * scale

        scores = np.asarray(output, dtype=np.float32).reshape(-1)
        if (
            scores.size != len(MODEL_LABELS)
            or not np.isfinite(scores).all()
            or np.any(scores < -0.01)
            or np.any(scores > 1.01)
            or not 0.9 <= float(scores.sum()) <= 1.1
        ):
            raise ClassifierUnavailableError("The waste model did not return valid softmax scores.")

        best_index = int(np.argmax(scores))
        label = MODEL_LABELS[best_index]
        return WastePrediction(
            predicted_label=label,
            waste_category=LABEL_CATEGORIES[label],
            confidence=float(scores[best_index]),
            model_version=self.model_version,
        )


@lru_cache(maxsize=1)
def get_classifier() -> WasteClassifier:
    return WasteClassifier(get_settings().waste_model_path)
