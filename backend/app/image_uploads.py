from fastapi import HTTPException, UploadFile, status


MAX_PHOTO_BYTES = 8 * 1024 * 1024
IMAGE_FORMATS = {
    "image/jpeg": (".jpg", lambda data: data.startswith(b"\xff\xd8\xff")),
    "image/png": (".png", lambda data: data.startswith(b"\x89PNG\r\n\x1a\n")),
    "image/webp": (
        ".webp",
        lambda data: len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    ),
}


def read_photo(photo: UploadFile) -> tuple[bytes, str]:
    image_format = IMAGE_FORMATS.get(photo.content_type or "")
    if image_format is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG, or WebP waste photo.",
        )
    contents = photo.file.read(MAX_PHOTO_BYTES + 1)
    if len(contents) > MAX_PHOTO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The waste photo must be 8 MB or smaller.",
        )
    extension, signature_check = image_format
    if not signature_check(contents):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="The uploaded file does not match its image type.",
        )
    return contents, extension
