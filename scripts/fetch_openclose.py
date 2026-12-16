"""전국 식당·카페·제과점·급식소 개업/폐업을 행안부 인허가 API에서 받아 저장합니다.

비밀값: DATA_GO_KR_KEY (공공데이터포털 일반 인증키, Decoding 값)
결과:  data/latest.json, data/history/YYYY-MM-DD.json, data/raw-sample.json
"""
import datetime as dt
import json
import os
import pathlib
import sys
import time
import urllib.parse
import urllib.request

BASES = ["http://apis.data.go.kr/1741000/", "https://apis.data.go.kr/1741000/"]
KINDS = {
    "general_restaurants": "일반음식점",
    "rest_cafes": "휴게음식점(카페)",
    "bakeries": "제과점",
    "group_meal_facilities": "집단급식소",
}
KST = dt.timezone(dt.timedelta(hours=9))
ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DAYS = int(os.environ.get("LOOKBACK_DAYS", "7"))


def call(kind, params, key):
    q = {"serviceKey": key, "returnType": "json", "numOfRows": "100", **params}
    qs = urllib.parse.urlencode(q)
    err = None
    for attempt in range(6):
        url = BASES[attempt % 2] + kind + "/info?" + qs
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # 일시 오류는 간격을 늘려 다시 시도
            err = e
            print(f"  다시 시도 {attempt + 1}: {type(e).__name__}", flush=True)
            time.sleep(min(60, 5 * 2 ** attempt))
    raise err


def items_of(doc):
    """응답 모양이 정확히 알려지지 않아, 목록(list of dict)을 찾아 돌려줍니다."""
    def walk(x):
        if isinstance(x, list) and x and isinstance(x[0], dict):
            return x
        if isinstance(x, dict):
            for k in ("items", "item", "body", "response", "data", "list"):
                if k in x:
                    got = walk(x[k])
                    if got is not None:
                        return got
            for v in x.values():
                got = walk(v)
                if got is not None:
                    return got
        return None
    found = walk(doc)
    if isinstance(found, dict):
        found = [found]
    return found or []


def fetch_all(kind, params, key, cap=200):
    rows = []
    for page in range(1, cap + 1):
        doc = call(kind, {**params, "pageNo": str(page)}, key)
        got = items_of(doc)
        if page == 1 and not rows:
            yield_sample[kind] = doc
        rows += got
        print(f"  {kind} {page}쪽 {len(got)}건", flush=True)
        if len(got) < 100:
            break
    return rows


yield_sample = {}


def pick(d, *cands):
    for c in cands:
        for k, v in d.items():
            if k.upper() == c and v not in (None, ""):
                return str(v).strip()
    return ""


def ymd(v):
    return "".join(ch for ch in str(v or "") if ch.isdigit())[:8]


try:
    from pyproj import Transformer
    _tf = Transformer.from_crs("EPSG:5174", "EPSG:4326", always_xy=True)
except Exception:
    _tf = None


def lonlat(x, y):
    try:
        if _tf and x and y:
            lo, la = _tf.transform(float(x), float(y))
            return round(lo, 6), round(la, 6)
    except Exception:
        pass
    return None, None


def slim(d, kind):
    addr = pick(d, "ROAD_NM_ADDR", "LOTNO_ADDR")
    lo, la = lonlat(pick(d, "CRD_INFO_X"), pick(d, "CRD_INFO_Y"))
    return {
        "kind": KINDS[kind],
        "name": pick(d, "BPLC_NM", "BPLCNM"),
        "type": pick(d, "BZSTAT_SE_NM", "UPTAENM", "INDUTY_TY_NM"),
        "addr": addr,
        "sido": addr.split(" ")[0] if addr else "",
        "sigungu": " ".join(addr.split(" ")[:2]) if addr else "",
        "tel": pick(d, "TELNO", "SITETEL", "LOCPLC_TELNO"),
        "open": ymd(pick(d, "LCPMT_YMD")),
        "close": ymd(pick(d, "CLSBIZ_YMD")),
        "status": pick(d, "DTL_SALS_STTS_NM", "SALS_STTS_NM"),
        "lon": lo,
        "lat": la,
        "area": pick(d, "LCTN_AREA", "FCLT_TOTAL_SCL"),
        "id": pick(d, "MNG_NO"),
    }


def main():
    key = os.environ.get("DATA_GO_KR_KEY", "").strip()
    if not key:
        print("공공데이터포털 인증키(DATA_GO_KR_KEY)가 아직 등록되지 않았습니다.")
        return 1
    DATA.mkdir(exist_ok=True)
    (DATA / "history").mkdir(exist_ok=True)
    today = dt.datetime.now(KST).date()
    since = today - dt.timedelta(days=DAYS)

    opened, closed, failed = [], [], []
    for kind in KINDS:
      try:
        rows = fetch_all(kind, {"cond[LCPMT_YMD::GTE]": since.strftime("%Y%m%d")}, key)
        opened += [slim(r, kind) for r in rows]
        upd = fetch_all(kind, {"cond[DAT_UPDT_PNT::GTE]": since.strftime("%Y%m%d") + "000000",
                               "cond[SALS_STTS_CD::EQ]": "03"}, key)
        for r in upd:
            s = slim(r, kind)
            if s["close"] and s["close"] >= since.strftime("%Y%m%d"):
                closed.append(s)
        print(f"{KINDS[kind]}: 개업 {len(rows)} / 폐업 처리 {len(upd)}", flush=True)
      except Exception as e:
        failed.append(KINDS[kind])
        print(f"{KINDS[kind]} 실패: {type(e).__name__} {e}", flush=True)

    (DATA / "raw-sample.json").write_text(
        json.dumps(yield_sample, ensure_ascii=False, indent=1)[:200000], encoding="utf-8")

    doc = {
        "source": "행정안전부 인허가 오픈API(공공데이터포털)",
        "since": since.isoformat(),
        "failed": failed,
        "fetchedAt": dt.datetime.now(KST).isoformat(timespec="seconds"),
        "opened": sorted(opened, key=lambda x: x["open"], reverse=True),
        "closed": sorted(closed, key=lambda x: x["close"], reverse=True),
    }
    text = json.dumps(doc, ensure_ascii=False)
    (DATA / "latest.json").write_text(text, encoding="utf-8")
    (DATA / "history" / f"{today.isoformat()}.json").write_text(text, encoding="utf-8")
    print(f"저장: 개업 {len(opened)}곳, 폐업 {len(closed)}곳 ({since} 이후), 실패 업종 {failed}", flush=True)
    return 1 if len(failed) == len(KINDS) else 0


if __name__ == "__main__":
    sys.exit(main())
