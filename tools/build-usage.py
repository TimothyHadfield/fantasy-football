"""Build data/usage-2026.json: weekly snap counts, target share, air yards and
red-zone work for every skill player, keyed by ESPN player id.

ESPN's fantasy API has no snaps, air yards, target share or red-zone numbers
(docs/usage-data-research.md), so this reads nflverse's public release files
(CC-BY 4.0) and slims them into one small file the site fetches same-origin.

    python tools/build-usage.py                      # download from nflverse, write data/usage-2026.json
    python tools/build-usage.py --from-dir DIR       # read week.csv.gz, snaps.csv.gz, pbp.csv.gz, players.csv.gz in DIR
    python tools/build-usage.py --out PATH --season 2026

Standard library only (csv, gzip, json, urllib), so it runs the same on the
GitHub runner and on a laptop with no pip installs.

The file is rewritten only when its data changed: an unchanged night leaves the
file byte for byte as it was (and "asOf" keeps the date the data last changed),
so the nightly workflow has nothing to commit.

Joins (the main risk; tests/test-usage-file.mjs pins them to ground truth):
  weekly stats  player_id (GSIS)     -> players.gsis_id -> players.espn_id
  snap counts   pfr_player_id (PFR)  -> players.pfr_id  -> players.espn_id
  play-by-play  rusher/receiver id (GSIS), counted per (GSIS, week) -> same as stats
"""
import argparse
import csv
import datetime
import gzip
import io
import json
import os
import sys
import urllib.request
from collections import defaultdict

BASE = "https://github.com/nflverse/nflverse-data/releases/download"
SOURCES = {
    "week": BASE + "/stats_player/stats_player_week_{season}.csv.gz",
    "snaps": BASE + "/snap_counts/snap_counts_{season}.csv.gz",
    "pbp": BASE + "/pbp/play_by_play_{season}.csv.gz",
    "players": BASE + "/players/players.csv.gz",
}
CREDIT = "Usage data: nflverse (CC-BY 4.0)"
# Positions kept. HB is PFR's spelling of RB in the snap file; FB is kept as FB.
SKILL = {"QB": "QB", "RB": "RB", "HB": "RB", "FB": "FB", "WR": "WR", "TE": "TE"}
# One row per player-week, in this order. Compact on purpose (the phone fetches it):
#   tm  = index into doc["teams"]          sp      = snap share, whole percent (82 = 82%)
#   ts, ays = target / air-yards share in tenths of a percent (357 = 35.7%)
#   trailing zeros are cut off a row (a missing tail value means 0)
COLS = ["w", "tm", "snp", "sp", "tgt", "rec", "rey", "ay", "ts", "ays", "car", "ry", "rzc", "rzt"]
ZERO_IF_MISSING = {"tgt", "rec", "rey", "ay", "ts", "ays", "car", "ry", "rzc", "rzt"}

csv.field_size_limit(10 ** 8)


def read_csv(name, args):
    """Rows of one source as dicts, from --from-dir or straight from nflverse."""
    if args.from_dir:
        path = os.path.join(args.from_dir, name + ".csv.gz")
        if os.path.exists(path):
            raw = gzip.open(path, "rb").read()
        else:
            raw = open(os.path.join(args.from_dir, name + ".csv"), "rb").read()
    else:
        url = SOURCES[name].format(season=args.season)
        req = urllib.request.Request(url, headers={"User-Agent": "usage-data-build"})
        with urllib.request.urlopen(req, timeout=300) as r:
            raw = gzip.decompress(r.read())
    return csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))


def num(v):
    """'27' / '27.0' / '' -> 27 / 27 / 0."""
    try:
        return int(round(float(v)))
    except (TypeError, ValueError):
        return 0


def scaled(v, factor):
    """'0.357142' with factor 1000 -> 357; '' -> None."""
    try:
        return int(round(float(v) * factor))
    except (TypeError, ValueError):
        return None


def build(args):
    season = str(args.season)
    gsis2espn, pfr2espn, info = {}, {}, {}
    for p in read_csv("players", args):
        e = (p.get("espn_id") or "").strip()
        if e.endswith(".0"):
            e = e[:-2]
        if not e:
            continue
        if p.get("gsis_id"):
            gsis2espn[p["gsis_id"]] = e
        if p.get("pfr_id"):
            pfr2espn[p["pfr_id"]] = e
        info[e] = p.get("display_name") or ""

    # Red-zone carries and targets, from play-by-play: ball at or inside the
    # opponent's 20 (yardline_100 <= 20), regular season, real runs and passes
    # only (play_type run/pass: no kneels, spikes or two-point tries).
    rz = defaultdict(lambda: [0, 0])
    for r in read_csv("pbp", args):
        if r.get("season_type") != "REG" or r.get("two_point_attempt") == "1":
            continue
        if r.get("play_type") not in ("run", "pass"):
            continue
        try:
            if float(r["yardline_100"]) > 20:
                continue
        except (TypeError, ValueError):
            continue
        if r.get("rush_attempt") == "1" and r.get("rusher_player_id"):
            rz[(r["rusher_player_id"], num(r["week"]))][0] += 1
        if r.get("pass_attempt") == "1" and r.get("sack") != "1" and r.get("receiver_player_id"):
            rz[(r["receiver_player_id"], num(r["week"]))][1] += 1

    players = {}   # espn id -> {"n", "p", weeks: {w: row dict}}
    dropped = {"stats": set(), "snaps": set()}

    def slot(e, name, pos, w):
        pl = players.setdefault(e, {"n": info.get(e) or name, "p": pos, "weeks": {}})
        return pl["weeks"].setdefault(w, {})

    for r in read_csv("week", args):
        if r.get("season_type") != "REG" or r.get("season") != season:
            continue
        pos = SKILL.get(r.get("position"))
        if not pos:
            continue
        e = gsis2espn.get(r["player_id"])
        if not e:
            dropped["stats"].add(r["player_id"])
            continue
        w = num(r["week"])
        z = rz.get((r["player_id"], w), [0, 0])
        slot(e, r.get("player_display_name"), pos, w).update({
            "tm": r.get("team") or None,
            "car": num(r.get("carries")), "ry": num(r.get("rushing_yards")),
            "tgt": num(r.get("targets")), "rec": num(r.get("receptions")),
            "rey": num(r.get("receiving_yards")), "ay": num(r.get("receiving_air_yards")),
            "ts": scaled(r.get("target_share"), 1000), "ays": scaled(r.get("air_yards_share"), 1000),
            "rzc": z[0], "rzt": z[1],
        })

    for r in read_csv("snaps", args):
        if r.get("game_type") != "REG" or r.get("season") != season:
            continue
        pos = SKILL.get(r.get("position"))
        if not pos or num(r.get("offense_snaps")) <= 0:
            continue
        e = pfr2espn.get(r["pfr_player_id"])
        if not e:
            dropped["snaps"].add(r["pfr_player_id"])
            continue
        s = slot(e, r.get("player"), pos, num(r["week"]))
        s["snp"] = num(r["offense_snaps"])
        s["sp"] = scaled(r.get("offense_pct"), 100)
        if not s.get("tm"):
            s["tm"] = r.get("team") or None

    teams = sorted({s["tm"] for pl in players.values() for s in pl["weeks"].values() if s.get("tm")})
    tix = {t: i for i, t in enumerate(teams)}
    out = {}
    for e in sorted(players, key=int):
        pl = players[e]
        rows = []
        for w in sorted(pl["weeks"]):
            s = dict(pl["weeks"][w], w=w)
            s["tm"] = tix.get(s.get("tm"))
            # A snap-only week (no stats line) had no touches: zeros, not blanks.
            # snp/sp stay null when a stats line has no snap line to match.
            row = [0 if (s.get(c) is None and c in ZERO_IF_MISSING) else s.get(c) for c in COLS]
            while row and row[-1] == 0:
                row.pop()
            rows.append(row)
        out[e] = {"n": pl["n"], "p": pl["p"], "w": rows}
    weeks = sorted({r[0] for p in out.values() for r in p["w"]})
    return out, weeks, teams, dropped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--season", type=int, default=2026)
    ap.add_argument("--from-dir")
    ap.add_argument("--out")
    ap.add_argument("--today", help="override the build date (tests)")
    args = ap.parse_args()
    out_path = args.out or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", f"usage-{args.season}.json")

    players, weeks, teams, dropped = build(args)
    if not players:
        sys.exit("no players built: refusing to write an empty file")
    doc = {
        "season": args.season,
        "asOf": args.today or datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "weeks": weeks,
        "credit": CREDIT,
        "source": "https://github.com/nflverse/nflverse-data",
        "license": "CC-BY-4.0",
        "cols": COLS,
        "teams": teams,
        "players": players,
    }
    # Unchanged data -> leave the file alone (keeps the old asOf; nothing to commit).
    try:
        old = json.load(open(out_path, encoding="utf-8"))
        same = {k: v for k, v in old.items() if k != "asOf"} == {k: v for k, v in doc.items() if k != "asOf"}
    except (OSError, ValueError):
        same = False
    txt = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    if same:
        print("unchanged: file left as it was")
    else:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(txt + "\n")
        print("written:", os.path.abspath(out_path))
    rows = sum(len(p["w"]) for p in players.values())
    print(f"players {len(players)}  rows {rows}  weeks {weeks[0]}-{weeks[-1]}  "
          f"bytes {len(txt)}  gzip {len(gzip.compress(txt.encode('utf-8')))}")
    print(f"dropped (no ESPN id): {len(dropped['stats'])} players from stats {sorted(dropped['stats'])}, "
          f"{len(dropped['snaps'])} with a snap {sorted(dropped['snaps'])}")


if __name__ == "__main__":
    main()
