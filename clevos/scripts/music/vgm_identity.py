"""Canonical game titles and composer credits for local SPC / rendered VGM rips.

These rips are not the commercial soundtrack albums. Album is the game title.
Artist is the composer only when one credit is solid; otherwise the game name stays.
"""
from __future__ import annotations

# Library / catalog game name -> album title shown for the rip.
GAME_ALBUM: dict[str, str] = {
    "Final Fantasy IV": "Final Fantasy IV",
    "Final Fantasy V": "Final Fantasy V",
    "Final Fantasy VI": "Final Fantasy VI",
    "Final Fantasy VII": "Final Fantasy VII",
    "Final Fantasy VIII": "Final Fantasy VIII",
    "Chrono Trigger": "Chrono Trigger",
    "Super Mario RPG": "Super Mario RPG",
    "Diddy's Kong Quest": "Donkey Kong Country 2",
    "Dixie Kong's Double Trouble!": "Donkey Kong Country 3",
    "Dixie Kong's Double Trouble": "Donkey Kong Country 3",
    "Donkey Kong Country 1": "Donkey Kong Country",
    "Mega Man": "Mega Man",
    "Mega Man 2": "Mega Man 2",
    "Mega Man 3": "Mega Man 3",
    "Mega Man X": "Mega Man X",
    "Mega Man X2": "Mega Man X2",
    "Mega Man X3": "Mega Man X3",
    "Rockman & Forte": "Mega Man & Bass",
    "Super Metroid": "Super Metroid",
    "Metroid": "Metroid",
    "Metroid Fusion": "Metroid Fusion",
    "Zelda - A Link to the Past": "The Legend of Zelda: A Link to the Past",
    "Zelda 2": "Zelda II: The Adventure of Link",
    "Yoshi's Island": "Yoshi's Island",
    "Contra": "Contra",
    "Contra 3 - The Alien Wars": "Contra III: The Alien Wars",
    "Castlevania": "Castlevania",
    "Castlevania 2": "Castlevania II: Simon's Quest",
    "Castlevania 3": "Castlevania III: Dracula's Curse",
    "Zombies Ate My Neighbors": "Zombies Ate My Neighbors",
    "Earthworm Jim 2": "Earthworm Jim 2",
    "Jurassic Park": "Jurassic Park",
    "Jurassic park": "Jurassic Park",
    "Life Force": "Life Force",
    "Super Bombliss": "Super Bombliss",
    "Super Mario Bros 2": "Super Mario Bros. 2",
    "Super Mario Bros 3": "Super Mario Bros. 3",
    "Super Bomberman 2": "Super Bomberman 2",
    "Super Bomberman 3": "Super Bomberman 3",
    "Duck Tales": "DuckTales",
    "Blaster Master": "Blaster Master",
    "E.V.O. Search for Eden": "E.V.O.: Search for Eden",
    "Double Dragon": "Double Dragon",
    "Double Dragon 2": "Double Dragon II: The Revenge",
    "Teenage Mutant Ninja Turtles": "Teenage Mutant Ninja Turtles",
    "Balloon Fight": "Balloon Fight",
    "Adventures Of Bayou Billy": "The Adventures of Bayou Billy",
    "Punch": "Punch-Out!!",
    "Wrecking Crew": "Wrecking Crew",
    "Gumshoe": "Gumshoe",
    "Guardian Legend": "The Guardian Legend",
    "Astyanax": "The Astyanax",
    "R.C. Pro": "R.C. Pro-Am",
    "Gunsmoke": "Gun.Smoke",
    "Tetris": "Tetris",
    "Rush 'n' Attack": "Rush'n Attack",
    "Metal Gear": "Metal Gear",
    "Faxanadu": "Faxanadu",
}

# Single composer credits solid enough to replace the game-as-artist tag.
GAME_ARTIST: dict[str, str] = {
    "Final Fantasy IV": "Nobuo Uematsu",
    "Final Fantasy V": "Nobuo Uematsu",
    "Final Fantasy VI": "Nobuo Uematsu",
    "Final Fantasy VII": "Nobuo Uematsu",
    "Final Fantasy VIII": "Nobuo Uematsu",
    "Chrono Trigger": "Yasunori Mitsuda",
    "Super Mario RPG": "Yoko Shimomura",
    "Yoshi's Island": "Koji Kondo",
    "Zelda - A Link to the Past": "Koji Kondo",
    "Super Mario Bros 2": "Koji Kondo",
    "Super Mario Bros 3": "Koji Kondo",
    "Donkey Kong Country 1": "David Wise",
    "Diddy's Kong Quest": "David Wise",
    "Dixie Kong's Double Trouble!": "Eveline Fischer",
    "Dixie Kong's Double Trouble": "Eveline Fischer",
    "Super Metroid": "Kenji Yamamoto, Minako Hamano",
    "Metroid": "Hirokazu Tanaka",
}

VGM_ALBUMS = set(GAME_ALBUM.values()) | {"Video Game OST"}


def game_key(name: str) -> str:
    return (name or "").strip()


def album_for(game: str) -> str:
    key = game_key(game)
    return GAME_ALBUM.get(key, key)


def artist_for(game: str) -> str:
    key = game_key(game)
    return GAME_ARTIST.get(key, key)


def is_vgm_rip(fields: dict[str, str]) -> bool:
    """True for local SPC rips, including rows already renamed off Video Game OST."""
    album = (fields.get("album") or "").strip()
    path = (fields.get("path") or "").replace("\\", "/")
    if album == "Video Game OST" or "/Video Game OST/" in path:
        return True
    parts = path.split("/")
    if len(parts) < 5 or parts[0] != "Music" or parts[1] != "Library":
        return False
    artist_folder, album_folder = parts[2], parts[3]
    for game, composer in GAME_ARTIST.items():
        folder = album_for(game).replace(":", " -")
        if artist_folder == composer and album_folder == folder and album == album_for(game):
            return True
    return False
