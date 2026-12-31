"""전국 업종별 개업/폐업을 행안부 인허가 API에서 받아 저장합니다.

비밀값: DATA_GO_KR_KEY (공공데이터포털 일반 인증키, Decoding 값)
결과:  data/latest.json(최근 7일 전국), data/sido/<시도>.json(60일 누적),
       data/stats.json(일별 건수), data/history/YYYY-MM-DD.json(14일), data/raw-sample.json
"""
import datetime as dt
import difflib
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASES = ["https://apis.data.go.kr/1741000/", "http://apis.data.go.kr/1741000/"]   # 열쇠가 주소에 실리므로 https 먼저, 안 될 때만 http
KINDS = {
    # 음식·식품
    "general_restaurants": "일반음식점",
    "rest_cafes": "휴게음식점(카페)",
    "bakeries": "제과점",
    "group_meal_facilities": "집단급식소",
    "contract_catering": "위탁급식영업",
    "group_meal_food_retailers": "집단급식소식품판매업",
    "instant_food_processors": "즉석판매제조가공업",
    "tourist_restaurants": "관광식당",
    "singing_bars": "단란주점",
    "entertainment_bars": "유흥주점",
    "food_manufacturing_processors": "식품제조가공업",
    "health_functional_food_general_retailers": "건강기능식품판매업",
    # 생활·뷰티·건강
    "beauty_salons": "미용업",
    "barber_shops": "이용업",
    "laundries": "세탁업",
    "public_baths": "목욕장업",
    "optical_shops": "안경업",
    "animal_hospitals": "동물병원",
    "pet_grooming": "동물미용업",
    "postpartum_care": "산후조리업",
    # 운동·여가
    "fitness_centers": "체력단련장(헬스)",
    "comprehensive_sports_facilities": "종합체육시설",
    "martial_arts_dojo": "체육도장",
    "golf_practice_ranges": "골프연습장",
    "swimming_pools": "수영장",
    "karaoke_rooms": "노래연습장",
    "pc_bangs": "PC방",
    "youth_game_providers": "청소년게임제공업",
    # 숙박
    "lodgings": "숙박업",
    "tourist_accommodations": "관광숙박업",
    "rural_homestays": "농어촌민박업",
    "foreigner_city_homestays": "외국인관광도시민박업",
    "tourist_pensions": "관광펜션업",
}
KST = dt.timezone(dt.timedelta(hours=9))
ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DAYS = int(os.environ.get("LOOKBACK_DAYS", "7"))
# 전화번호 공개 여부. 기본은 숨김(12/18 사장님 결정, 법무 검토 전). 다시 켜려면 환경변수 SHOW_TEL=1
SHOW_TEL = os.environ.get("SHOW_TEL", "0") == "1"
TEL_KEYS = ("TELNO", "SITETEL", "LOCPLC_TELNO")


_PREF = [0]   # BASES의 처음(https)부터. 안 되면 http로 넘어가고, 성공한 쪽을 이어서 씀

# 다른 컴퓨터로 바꿔 다시 부르면 안 되는 답: 횟수 초과(22), 차단된 IP(29), 인증키 문제(30·31), 권한 없음(20)
STOP_CODES = {"20", "22", "29", "30", "31"}
KIND_ONLY = {"20", "403"}   # 한 업종만 신청이 안 됐을 수도 있는 거절. 나머지 업종은 계속 받음


class Refused(Exception):
    """연결은 됐지만 서버가 거절한 답."""

    def __init__(self, code):
        super().__init__(f"서버가 거절함({code})")
        self.code = str(code)


def result_code(text):
    """정상 응답(200) 안에 들어 있는 오류 번호. 없거나 정상(0·00·000), 해당 자료 없음(03)이면 빈 문자열."""
    m = re.search(r'returnReasonCode"?\s*[>:]\s*"?(\d+)', text) or re.search(r'resultCode"?\s*[>:]\s*"?(\d+)', text)
    code = m.group(1) if m else ""
    return "" if not code or int(code) in (0, 3) else f"{int(code):02d}"


def call(kind, params, key):
    q = {"serviceKey": key, "returnType": "json", "numOfRows": "100", **params}
    qs = urllib.parse.urlencode(q)
    err = None
    for attempt in range(6):
        idx = (_PREF[0] + attempt) % 2  # 마지막으로 성공한 주소부터
        url = BASES[idx] + kind + "/info?" + qs
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                text = r.read().decode("utf-8")
            code = result_code(text)
            if code in STOP_CODES:
                raise Refused(code)
            if code:
                raise ValueError(f"오류 번호 {code}")
            doc = json.loads(text)
            _PREF[0] = idx
            return doc
        except Refused:
            raise
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):
                raise Refused(e.code)
            if e.code == 404:  # 주소가 틀림: 다시 해 봐야 소용없음
                raise
            err = e
            print(f"  다시 시도 {attempt + 1}: HTTP {e.code}", flush=True)
            time.sleep(2 if attempt == 0 else min(60, 5 * 2 ** attempt))
        except Exception as e:  # 일시 오류는 간격을 늘려 다시 시도
            err = e
            print(f"  다시 시도 {attempt + 1}: {type(e).__name__}", flush=True)
            time.sleep(2 if attempt == 0 else min(60, 5 * 2 ** attempt))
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


def sgg_of(addr):
    """시군구: 세종처럼 시군구가 없는 곳은 시도 이름 그대로."""
    if not addr:
        return ""
    parts = addr.split(" ")
    if parts[0].startswith("세종"):
        return parts[0]
    return " ".join(parts[:2])


def area_of(v):
    try:
        f = float(v)
        return "" if f <= 0 else (str(int(f)) if f == int(f) else f"{f:.1f}")
    except Exception:
        return ""


def slim(d, kind):
    addr = pick(d, "ROAD_NM_ADDR", "LOTNO_ADDR")
    lo, la = lonlat(pick(d, "CRD_INFO_X"), pick(d, "CRD_INFO_Y"))
    return {
        "kind": KINDS[kind],
        "name": pick(d, "BPLC_NM", "BPLCNM"),
        "type": pick(d, "BZSTAT_SE_NM", "UPTAENM", "INDUTY_TY_NM"),
        "addr": addr,
        "sido": addr.split(" ")[0] if addr else "",
        "sigungu": sgg_of(addr),
        "tel": pick(d, *TEL_KEYS) if SHOW_TEL else "",
        "open": ymd(pick(d, "LCPMT_YMD")),
        "close": ymd(pick(d, "CLSBIZ_YMD")),
        "status": pick(d, "DTL_SALS_STTS_NM", "SALS_STTS_NM"),
        "lon": lo,
        "lat": la,
        "area": area_of(pick(d, "LCTN_AREA", "FCLT_TOTAL_SCL")),
        "id": pick(d, "MNG_NO"),
        "multi": pick(d, "MLT_UTZTN_BSNSSP_YN"),   # 다중이용업소 여부(Y/N, 없는 업종은 빈칸)
    }


KEEP_DAYS = 60
LATEST_DAYS = 7


def rec_key(r, ev):
    return ev + "|" + r.get("kind", "") + "|" + (r.get("id") or (r.get("name", "") + "|" + r.get("addr", "")))


def load_store():
    store = {}
    for f in sorted((DATA / "sido").glob("*.json")):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for ev in ("opened", "closed"):
            for r in d.get(ev, []):
                if (r.get("sido") or "").startswith("세종"):
                    r["sigungu"] = r["sido"]
                store[rec_key(r, ev)] = (ev, r)
    return store


def ev_date(ev, r):
    return r.get("open" if ev == "opened" else "close") or ""


# '같은 자리' 추정: 새 가게와 같은 주소·같은 업종에서 앞뒤 30일 안에 폐업한 다른 상호가 있으면 r["prev"]에 적음.
# 틀리게 붙이는 것보다 빠뜨리는 편이 나으므로 애매하면 붙이지 않음
SAME_DAYS = 30
SAME_SKIP_KINDS = {"즉석판매제조가공업", "건강기능식품판매업", "집단급식소", "위탁급식영업", "집단급식소식품판매업", "식품제조가공업",
                   "농어촌민박업", "외국인관광도시민박업"}  # 민박은 사는 집일 수 있어 뺌
# 매장이 자주 바뀌거나 여러 가게가 한 주소를 쓰는 곳
SAME_SKIP_PLACE = re.compile(
    r"마트|백화점|아울렛|아웃렛|하나로|홈플러스|롯데몰|스타필드|타임스퀘어|코엑스|몰[\s,()]|쇼핑|슈퍼|농협|수협|축협|"
    r"축제|행사|페스타|한시|임시|팝업|푸드트럭|광장|공원|일원|컨벤션|전시|박람회|터미널|공항|휴게소|역사|지하철|대학교|병원|"
    r"일부|공유주방|공유미용실|키친|방송|\*")


def norm_addr(a):
    return re.sub(r"\s+", "", a or "")


def norm_name(n):
    n = re.sub(r"주식회사|유한회사|\(주\)|㈜|\(유\)", "", n or "")
    return re.sub(r"[^0-9a-z가-힣]", "", n.lower())


def same_owner_name(a, b):
    """이름만 조금 바꾼 것으로 보이면 True"""
    a, b = norm_name(a), norm_name(b)
    if not a or not b:
        return True
    m = difflib.SequenceMatcher(None, a, b)
    return a in b or b in a or a[:3] == b[:3] or m.ratio() >= 0.5 or m.find_longest_match(0, len(a), 0, len(b)).size >= 4


def day(s):
    try:
        return dt.datetime.strptime((s or "")[:8], "%Y%m%d").date()
    except ValueError:
        return None


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def same_excluded():
    """틀렸다고 확인된 가게의 허가번호(한 줄에 하나, # 뒤는 설명)"""
    f = pathlib.Path(__file__).with_name("same_place_exclude.txt")
    if not f.exists():
        return set()
    return {x.split("#")[0].strip() for x in f.read_text(encoding="utf-8").splitlines()} - {""}


def mark_same_place(store, today):
    skip = same_excluded()
    count, closed = {}, {}
    for ev, r in store.values():
        r.pop("prev", None)
        a = norm_addr(r.get("addr"))
        count[a] = count.get(a, 0) + 1
        if ev == "closed":
            closed.setdefault((a, r.get("kind")), []).append(r)
    n = 0
    for ev, r in store.values():
        a = norm_addr(r.get("addr"))
        if ev != "opened" or not a or count[a] != 2 or r.get("kind") in SAME_SKIP_KINDS or r.get("id") in skip:
            continue
        c = (closed.get((a, r.get("kind"))) or [None])[0]
        o, x = day(r.get("open")), day(c.get("close")) if c else None
        if not o or not x or x > today or abs((o - x).days) > SAME_DAYS:
            continue
        if SAME_SKIP_PLACE.search(f"{r['addr']} {r['name']} {c['name']} "):
            continue
        if same_owner_name(r["name"], c["name"]):
            continue
        sa, sb = num(r.get("area")), num(c.get("area"))
        if sa and sb:
            if not 0.8 <= sa / sb <= 1.25:   # 면적이 크게 다르면 같은 칸이 아닐 수 있음
                continue
        elif not re.search(r"\d호", r["addr"]):   # 면적을 모르면 호수까지 같을 때만
            continue
        r["prev"] = {"name": c["name"], "close": c["close"]}
        n += 1
    return n


def write_outputs(store, today, failed, fetched_at):
    if not SHOW_TEL:  # 이전에 저장된 번호도 지움
        for _ev, _r in store.values():
            _r["tel"] = ""
    t = today.strftime("%Y%m%d")
    keep_from = (today - dt.timedelta(days=KEEP_DAYS)).strftime("%Y%m%d")
    week_from = (today - dt.timedelta(days=LATEST_DAYS + 2)).strftime("%Y%m%d")  # 첫 화면은 항상 최근 7일
    # 오래된 것 정리
    for k in [k for k, (ev, r) in store.items() if ev_date(ev, r) < keep_from]:
        del store[k]
    print(f"같은 자리(추정) {mark_same_place(store, today)}곳", flush=True)
    by_sido = {}
    latest = {"opened": [], "closed": []}
    days = [(today - dt.timedelta(days=i)).strftime("%Y%m%d") for i in range(KEEP_DAYS, -1, -1)]
    idx = {d: i for i, d in enumerate(days)}
    stats = {"_전국": {"o": [0] * len(days), "c": [0] * len(days)}}
    for ev, r in store.values():
        sd = r.get("sido") or "기타"
        by_sido.setdefault(sd, {"opened": [], "closed": []})[ev].append(r)
        d = ev_date(ev, r)
        if d >= week_from:
            latest[ev].append(r)
        if d in idx:
            for scope in ("_전국", sd, r.get("sigungu") or ""):
                if not scope:
                    continue
                s = stats.setdefault(scope, {"o": [0] * len(days), "c": [0] * len(days)})
                s["o" if ev == "opened" else "c"][idx[d]] += 1
    srt = lambda ev: (lambda x: (ev_date(ev, x), x.get("seen", "")))
    meta = {
        "source": "행정안전부 인허가 오픈API(공공데이터포털)",
        "failed": failed,
        "fetchedAt": fetched_at,
        "today": t,
    }
    (DATA / "sido").mkdir(exist_ok=True)
    for sd, d in by_sido.items():
        out = {**meta, "sido": sd, "since": keep_from,
               "opened": sorted(d["opened"], key=srt("opened"), reverse=True),
               "closed": sorted(d["closed"], key=srt("closed"), reverse=True)}
        (DATA / "sido" / f"{sd}.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    doc = {**meta, "since": week_from,
           "sidoFiles": sorted(by_sido),
           "opened": sorted(latest["opened"], key=srt("opened"), reverse=True),
           "closed": sorted(latest["closed"], key=srt("closed"), reverse=True)}
    text = json.dumps(doc, ensure_ascii=False)
    (DATA / "latest.json").write_text(text, encoding="utf-8")
    (DATA / "history" / f"{today.isoformat()}.json").write_text(text, encoding="utf-8")
    (DATA / "stats.json").write_text(json.dumps({**meta, "days": days, "scopes": stats}, ensure_ascii=False),
                                     encoding="utf-8")
    # history는 최근 14일만 남김
    hist = sorted((DATA / "history").glob("*.json"))
    for f in hist[:-14]:
        f.unlink()
    return len(latest["opened"]), len(latest["closed"]), len(store)


def main():
    key = os.environ.get("DATA_GO_KR_KEY", "").strip()
    if not key:
        print("공공데이터포털 인증키(DATA_GO_KR_KEY)가 아직 등록되지 않았습니다.")
        return 1
    DATA.mkdir(exist_ok=True)
    (DATA / "history").mkdir(exist_ok=True)
    today = dt.datetime.now(KST).date()
    since = today - dt.timedelta(days=DAYS)
    seen = today.strftime("%Y%m%d")
    store = load_store()
    if not store and (DATA / "latest.json").exists():  # 1판 자료 이어받기
        try:
            old = json.loads((DATA / "latest.json").read_text(encoding="utf-8"))
            for ev in ("opened", "closed"):
                for r in old.get(ev, []):
                    r.setdefault("seen", ymd(old.get("fetchedAt", "")) or seen)
                    r["area"] = area_of(r.get("area"))
                    store[rec_key(r, ev)] = (ev, r)
        except Exception:
            pass
    before = set(store)
    known = {r.get("kind") for _, r in store.values()}

    failed, refused = [], 0
    for kind in KINDS:
        try:
            rows = fetch_all(kind, {"cond[LCPMT_YMD::GTE]": since.strftime("%Y%m%d")}, key)
            upd = fetch_all(kind, {"cond[DAT_UPDT_PNT::GTE]": since.strftime("%Y%m%d") + "000000",
                                   "cond[SALS_STTS_CD::EQ]": "03"}, key)
        except Exception as e:
            failed.append(KINDS[kind])
            print(f"{KINDS[kind]} 실패: {type(e).__name__} {e}", flush=True)
            refused += isinstance(e, Refused)
            if isinstance(e, Refused) and (e.code not in KIND_ONLY or refused == 3 == len(failed) == list(KINDS).index(kind) + 1):
                print("서버가 거절해 멈춥니다. 다른 컴퓨터에서 다시 받지 않습니다. 자료는 바꾸지 않습니다.", flush=True)
                if os.environ.get("GITHUB_OUTPUT"):
                    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
                        f.write("refused=1\n")
                return 2
            if len(failed) == 3 and list(KINDS).index(kind) == 2:  # 처음 3개가 모두 실패 = 서버 전체가 응답 없음(12/19). 3시간 매달리지 않고 다음 회차에 맡김
                print("공공데이터 서버가 응답하지 않아 이번 회차를 멈춥니다. 자료는 바꾸지 않습니다.", flush=True)
                return 1
            continue
        for ev, src in (("opened", rows), ("closed", upd)):
            for raw in src:
                r = slim(raw, kind)
                if ev == "closed" and not (r["close"] and r["close"] >= since.strftime("%Y%m%d")):
                    continue
                k = rec_key(r, ev)
                if k in store:
                    r["seen"] = store[k][1].get("seen", seen)
                elif KINDS[kind] not in known:  # 처음 수집하는 업종은 NEW로 쏟아내지 않음
                    r["seen"] = (r["open"] if ev == "opened" else r["close"]) or seen
                else:
                    r["seen"] = seen
                store[k] = (ev, r)
        print(f"{KINDS[kind]}: 개업 {len(rows)} / 폐업 처리 {len(upd)}", flush=True)

    _raw = json.dumps(yield_sample, ensure_ascii=False, indent=1)
    if not SHOW_TEL:  # 원본 표본에서도 번호 칸을 비움
        import re
        _raw = re.sub(r'("(?:TELNO|SITETEL|LOCPLC_TELNO)":\s*)"[^"]*"', r'\1""', _raw)
    (DATA / "raw-sample.json").write_text(_raw[:200000], encoding="utf-8")
    fetched_at = dt.datetime.now(KST).isoformat(timespec="seconds")
    no, nc, total = write_outputs(store, today, failed, fetched_at)
    print(f"저장: 최근 개업 {no}곳, 폐업 {nc}곳, 새로 들어온 {len(set(store) - before)}건, "
          f"60일 누적 {total}건, 실패 업종 {failed}", flush=True)
    return 1 if len(failed) == len(KINDS) else 0


if __name__ == "__main__":
    sys.exit(main())
