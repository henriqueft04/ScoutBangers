"""
Upload instrumentals made by align.py to the Drive "Instrumentais" folder
(inside the music folder). The sync worker copies them to the audio bucket
within about 15 minutes, and the app's "Sem voz" switch can play them.

  .venv/bin/python publish.py SONG_ID OUT_DIR [SONG_ID OUT_DIR ...]

For each pair, OUT_DIR/instrumental.mp3 is uploaded as
"<song title> (Instrumental).mp3", with the song's id stored on the file
(Drive appProperties), so the match survives renaming either file. A song
that already has one in the folder gets it replaced, not a second copy.

Uses the Drive credentials of apps/web/.env.local (the same ones the app
uses to add approved songs).
"""

from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parents[2] / "apps" / "web" / ".env.local"
SONGS_URL = "https://scoutbangers.com/api/songs"
FILES = "https://www.googleapis.com/drive/v3/files"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
FOLDER_NAME = "instrumentais"


def read_env() -> dict[str, str]:
    env = {}
    for line in ENV_FILE.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def request(url: str, *, token: str | None = None, method: str = "GET",
            data: bytes | None = None, headers: dict | None = None) -> dict:
    all_headers = dict(headers or {})
    if token:
        all_headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, method=method, headers=all_headers)
    try:
        with urllib.request.urlopen(req) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        sys.exit(f"{method} {url.split('?')[0]} failed: {error.code} {error.read().decode()[:300]}")


def access_token(env: dict[str, str]) -> str:
    for key in ("GOOGLE_REFRESH_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"):
        if not env.get(key):
            sys.exit(f"{key} is missing from {ENV_FILE}")
    body = urllib.parse.urlencode({
        "client_id": env["GOOGLE_CLIENT_ID"],
        "client_secret": env["GOOGLE_CLIENT_SECRET"],
        "refresh_token": env["GOOGLE_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }).encode()
    data = request("https://oauth2.googleapis.com/token", method="POST", data=body,
                   headers={"Content-Type": "application/x-www-form-urlencoded"})
    return data["access_token"]


def find_files(token: str, query: str, fields: str = "id,name") -> list[dict]:
    """Every match, over as many pages as Drive splits them into."""
    found: list[dict] = []
    page = None
    while True:
        params = {"q": f"{query} and trashed = false", "pageSize": "1000",
                  "fields": f"nextPageToken,files({fields})"}
        if page:
            params["pageToken"] = page
        data = request(f"{FILES}?{urllib.parse.urlencode(params)}", token=token)
        found += data["files"]
        page = data.get("nextPageToken")
        if not page:
            return found


def instrumentals_folder(token: str, music_folder: str) -> str:
    folders = find_files(
        token, f"'{music_folder}' in parents and mimeType = 'application/vnd.google-apps.folder'")
    for folder in folders:
        if folder["name"].strip().lower() == FOLDER_NAME:
            return folder["id"]
    sys.exit("no 'Instrumentais' folder in the music folder")


def upload(token: str, *, file: Path, metadata: dict, replace: str | None) -> dict:
    """A new file (metadata names its folder), or new contents for `replace`."""
    boundary = uuid.uuid4().hex
    body = b"".join([
        f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode(),
        json.dumps(metadata).encode(),
        f"\r\n--{boundary}\r\nContent-Type: audio/mpeg\r\n\r\n".encode(),
        file.read_bytes(),
        f"\r\n--{boundary}--\r\n".encode(),
    ])
    url = f"{UPLOAD}/{replace}" if replace else UPLOAD
    return request(
        f"{url}?uploadType=multipart&fields=id,name",
        token=token,
        method="PATCH" if replace else "POST",
        data=body,
        headers={"Content-Type": f"multipart/related; boundary={boundary}"},
    )


def main() -> None:
    args = sys.argv[1:]
    if not args or len(args) % 2:
        sys.exit(__doc__)
    pairs = [(args[i], Path(args[i + 1]) / "instrumental.mp3") for i in range(0, len(args), 2)]
    for _, file in pairs:
        if not file.exists():
            sys.exit(f"{file} does not exist")

    # Cloudflare turns away Python's default User-Agent.
    songs_request = urllib.request.Request(SONGS_URL, headers={"User-Agent": "scoutbangers-publish"})
    with urllib.request.urlopen(songs_request) as response:
        songs = {song["id"]: song for song in json.load(response)}
    for song_id, _ in pairs:
        if song_id not in songs:
            sys.exit(f"{song_id} is not in the song list")

    env = read_env()
    token = access_token(env)
    folder = instrumentals_folder(token, env["DRIVE_FOLDER_ID"])

    for song_id, file in pairs:
        song = songs[song_id]
        existing = find_files(
            token,
            f"'{folder}' in parents and appProperties has {{ key='songId' and value='{song_id}' }}",
        )
        metadata = {
            "name": f"{song['title']} (Instrumental).mp3",
            "mimeType": "audio/mpeg",
            "appProperties": {"songId": song_id, "madeFrom": song["modifiedTime"]},
        }
        if existing:
            done = upload(token, file=file, metadata=metadata, replace=existing[0]["id"])
            print(f"replaced {done['name']}")
        else:
            done = upload(token, file=file, metadata={**metadata, "parents": [folder]}, replace=None)
            print(f"uploaded {done['name']}")
    print("The sync copies them to the app within about 15 minutes.")


if __name__ == "__main__":
    main()
