# importing required libraries
import gc
import hmac
import os
import pickle
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from functools import wraps
from urllib.parse import parse_qs, urlparse

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
os.environ.setdefault("TF_ENABLE_ONEDNN_OPTS", "0")

import numpy as np
import pandas as pd
import tensorflow as tf
from flask import Flask, flash, redirect, render_template, request, session, url_for
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from tensorflow.keras.layers import TextVectorization
from tensorflow.keras.models import load_model
from textblob import TextBlob

# Keep TensorFlow thread pools lean on small containers (e.g. Render free tier)
try:
    tf.config.threading.set_intra_op_parallelism_threads(1)
    tf.config.threading.set_inter_op_parallelism_threads(1)
except RuntimeError:
    pass

MAX_YOUTUBE_COMMENTS = int(os.environ.get("MAX_YOUTUBE_COMMENTS", "150"))
MAX_CSV_COMMENTS = int(os.environ.get("MAX_CSV_COMMENTS", "500"))
INFERENCE_BATCH_SIZE = int(os.environ.get("INFERENCE_BATCH_SIZE", "32"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.path.join(BASE_DIR, ".env")
ACTIVITY_DB_PATH = os.path.join(BASE_DIR, "activity.db")


def load_dotenv_file(path=ENV_PATH):
    """Minimal stdlib .env loader so real env vars always take precedence."""
    if not os.path.exists(path):
        return
    try:
        with open(path, "r", encoding="utf-8") as fh:
            for raw_line in fh:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'")
                if key:
                    os.environ.setdefault(key, value)
    except OSError as exc:
        print("Warning: unable to read .env:", exc)


def save_env_key(key, value, path=ENV_PATH):
    """Safely update or append a single key in .env and apply it to os.environ."""
    lines = []
    updated = False
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as fh:
            lines = fh.readlines()
    new_lines = []
    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            existing_key = stripped.split("=", 1)[0].strip()
            if existing_key == key:
                new_lines.append(f"{key}={value}\n")
                updated = True
                continue
        new_lines.append(line if line.endswith("\n") else line + "\n")
    if not updated:
        new_lines.append(f"{key}={value}\n")
    tmp_path = path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.writelines(new_lines)
    os.replace(tmp_path, path)
    os.environ[key] = value


def mask_secret(value):
    if not value:
        return ""
    if len(value) <= 10:
        return "•" * len(value)
    return f"{value[:4]}••••••{value[-4:]}"


load_dotenv_file()

app = Flask(__name__)

app.config["UPLOAD_FOLDER"] = "static/uploads"
app.secret_key = os.environ.get('FLASK_SECRET_KEY')

if not app.secret_key:
    raise RuntimeError("FLASK_SECRET_KEY environment variable is missing")


# --- Device & Activity Audit Tracking (SQLite) ---

IST = timezone(timedelta(hours=5, minutes=30))


def _ist_now():
    return datetime.now(IST)


def _fmt_ts(dt=None):
    dt = dt or _ist_now()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    else:
        dt = dt.astimezone(IST)
    return dt.strftime("%Y-%m-%d %H:%M:%S IST")


def _parse_ts(ts_str):
    if not ts_str:
        return None
    for fmt, tz in (
        ("%Y-%m-%d %H:%M:%S IST", IST),
        ("%Y-%m-%d %H:%M:%S UTC", timezone.utc),
    ):
        try:
            return datetime.strptime(ts_str, fmt).replace(tzinfo=tz)
        except ValueError:
            continue
    return None


def _to_ist_display(ts_str):
    dt = _parse_ts(ts_str)
    if dt is None:
        return ts_str or ""
    return dt.astimezone(IST).strftime("%Y-%m-%d %H:%M:%S IST")


def init_activity_db():
    with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS device_sessions (
                device_id TEXT PRIMARY KEY,
                ip_address TEXT,
                user_agent TEXT,
                device_type TEXT,
                os_name TEXT,
                browser_name TEXT,
                is_admin INTEGER DEFAULT 0,
                is_logged_in INTEGER DEFAULT 0,
                first_seen TEXT,
                last_seen TEXT,
                visit_count INTEGER DEFAULT 0,
                last_action TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT,
                device_id TEXT,
                ip_address TEXT,
                device_type TEXT,
                os_name TEXT,
                browser_name TEXT,
                user_role TEXT,
                action TEXT,
                details TEXT,
                method TEXT,
                path TEXT
            )
            """
        )
        conn.commit()


def get_client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.remote_addr or "unknown"


def parse_user_agent(ua_string):
    ua = (ua_string or "").lower()
    if not ua:
        return "Unknown", "Unknown", "Unknown"

    if any(b in ua for b in ("bot", "crawler", "spider", "curl", "python-requests", "headless")):
        device_type = "Bot / Script"
    elif "ipad" in ua or "tablet" in ua or ("android" in ua and "mobile" not in ua):
        device_type = "Tablet"
    elif any(m in ua for m in ("iphone", "ipod", "android", "mobile", "windows phone")):
        device_type = "Mobile"
    else:
        device_type = "Desktop"

    if "windows nt" in ua:
        os_name = "Windows"
    elif "iphone" in ua or "ipad" in ua or "ipod" in ua:
        os_name = "iOS"
    elif "android" in ua:
        os_name = "Android"
    elif "cros" in ua:
        os_name = "ChromeOS"
    elif "mac os x" in ua or "macintosh" in ua:
        os_name = "macOS"
    elif "linux" in ua:
        os_name = "Linux"
    else:
        os_name = "Other"

    if "edg/" in ua or "edge/" in ua:
        browser = "Edge"
    elif "opr/" in ua or "opera" in ua:
        browser = "Opera"
    elif "firefox/" in ua:
        browser = "Firefox"
    elif "chrome/" in ua or "crios/" in ua:
        browser = "Chrome"
    elif "safari/" in ua:
        browser = "Safari"
    else:
        browser = "Other"

    return device_type, os_name, browser


def ensure_device_session(increment_visit=False, action_label=None):
    device_id = session.get("device_id")
    if not device_id:
        device_id = uuid.uuid4().hex
        session["device_id"] = device_id
        session.permanent = True

    ip = get_client_ip()
    ua = (request.headers.get("User-Agent") or "")[:300]
    device_type, os_name, browser_name = parse_user_agent(ua)
    now = _fmt_ts()
    is_admin = 1 if session.get("is_admin") else 0

    try:
        with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
            row = conn.execute(
                "SELECT visit_count, is_logged_in FROM device_sessions WHERE device_id = ?",
                (device_id,),
            ).fetchone()
            if row is None:
                conn.execute(
                    """
                    INSERT INTO device_sessions (
                        device_id, ip_address, user_agent, device_type, os_name,
                        browser_name, is_admin, is_logged_in, first_seen, last_seen,
                        visit_count, last_action
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        device_id, ip, ua, device_type, os_name, browser_name,
                        is_admin, is_admin, now, now, 1 if increment_visit else 0,
                        action_label or "Connected",
                    ),
                )
            else:
                new_count = (row[0] or 0) + (1 if increment_visit else 0)
                if action_label:
                    conn.execute(
                        """
                        UPDATE device_sessions
                        SET ip_address=?, user_agent=?, device_type=?, os_name=?,
                            browser_name=?, is_admin=?, last_seen=?, visit_count=?,
                            last_action=?
                        WHERE device_id=?
                        """,
                        (
                            ip, ua, device_type, os_name, browser_name,
                            max(is_admin, row[1] or 0) if is_admin else 0,
                            now, new_count, action_label, device_id,
                        ),
                    )
                else:
                    conn.execute(
                        """
                        UPDATE device_sessions
                        SET ip_address=?, user_agent=?, device_type=?, os_name=?,
                            browser_name=?, last_seen=?, visit_count=?
                        WHERE device_id=?
                        """,
                        (ip, ua, device_type, os_name, browser_name, now, new_count, device_id),
                    )
            conn.commit()
    except sqlite3.Error as exc:
        print("Activity DB error:", exc)

    return device_id, ip, device_type, os_name, browser_name


def log_activity(action, details=""):
    device_id, ip, device_type, os_name, browser_name = ensure_device_session(
        increment_visit=False, action_label=action
    )
    role = "admin" if session.get("is_admin") else "visitor"
    now = _fmt_ts()
    try:
        with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
            conn.execute(
                """
                INSERT INTO activity_logs (
                    timestamp, device_id, ip_address, device_type, os_name,
                    browser_name, user_role, action, details, method, path
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    now, device_id, ip, device_type, os_name, browser_name,
                    role, action, (details or "")[:240], request.method, request.path,
                ),
            )
            conn.commit()
    except sqlite3.Error as exc:
        print("Activity log error:", exc)


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("is_admin"):
            flash("Please sign in as admin to access the Admin Block.", "info")
            return redirect(url_for("login"))
        return fn(*args, **kwargs)
    return wrapper


init_activity_db()

PAGE_VISIT_LABELS = {
    "/": "Viewed Home",
    "/home": "Viewed Home",
    "/about": "Viewed About",
    "/category": "Viewed Categories",
    "/contact": "Opened URL Scanner",
    "/predict": "Opened URL Scanner",
    "/upload": "Opened Sentiment Lab",
    "/upload/csv": "Opened Sentiment Lab",
    "/upload1": "Opened Toxicity CSV Scanner",
    "/admin": "Viewed Admin Block",
}


@app.before_request
def track_request():
    path = request.path or ""
    if path.startswith("/static/") or path == "/favicon.ico":
        return
    if request.method == "GET" and path in PAGE_VISIT_LABELS:
        ensure_device_session(increment_visit=True, action_label=PAGE_VISIT_LABELS[path])
        log_activity(PAGE_VISIT_LABELS[path], f"Visited {path}")
    else:
        ensure_device_session(increment_visit=False)

# Allowed extensions
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "gif"}

def allowed_file(filename):
    """Check if the uploaded file is allowed."""
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS
# Load Tesseract OCR

# Load the saved vocabulary for text vectorization
with open(os.path.join(BASE_DIR, "vectorizer_vocab.pkl"), "rb") as f:
    vocab = pickle.load(f)

# Rebuild the vectorizer and set its vocabulary
loaded_vectorizer = TextVectorization(max_tokens=20000, output_sequence_length=1800, output_mode='int')
loaded_vectorizer.set_vocabulary(vocab)

# Load the trained model in inference-only mode (compile=False saves memory & startup time)
loaded_model = load_model(os.path.join(BASE_DIR, "youtube_comment_classification_model.h5"), compile=False)

# Define toxicity categories
categories = ["Toxic", "Severe Toxic", "Obscene", "Threat", "Insult", "Identity Hate"]


@app.route("/healthz")
def healthz():
    return {"status": "ok"}, 200


@app.route("/")
@app.route("/home")
def home():
    return render_template("index.html")


@app.route("/login", methods=["GET", "POST"])
@app.route("/admin/login", methods=["GET", "POST"])
def login():
    admin_user = os.environ.get("ADMIN_USERNAME")
    admin_pass = os.environ.get("ADMIN_PASSWORD")
    admin_configured = bool(admin_user and admin_pass)

    if session.get("is_admin") and request.method == "GET":
        return redirect(url_for("admin_dashboard"))

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "").strip()

        if not admin_configured:
            flash("Admin credentials are not configured yet. Set ADMIN_USERNAME and ADMIN_PASSWORD in .env.", "danger")
            return render_template("login.html", admin_configured=False)

        if hmac.compare_digest(username, admin_user) and hmac.compare_digest(password, admin_pass):
            session["is_admin"] = True
            session["admin_username"] = username
            device_id = ensure_device_session(increment_visit=False, action_label="Admin Login")[0]
            try:
                with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
                    conn.execute(
                        "UPDATE device_sessions SET is_admin = 1, is_logged_in = 1, last_seen = ?, last_action = ? WHERE device_id = ?",
                        (_fmt_ts(), "Admin Login", device_id),
                    )
                    conn.commit()
            except sqlite3.Error:
                pass
            log_activity("Admin Login", f"Signed in as {username}")
            flash("Welcome to the Admin Block!", "success")
            return redirect(url_for("admin_dashboard"))
        else:
            log_activity("Admin Login Failed", f"Failed attempt for user '{username or 'empty'}'")
            flash("Invalid username or password.", "danger")
            return render_template("login.html", admin_configured=admin_configured)

    return render_template("login.html", admin_configured=admin_configured)


@app.route("/logout")
def logout():
    device_id = session.get("device_id")
    if session.get("is_admin"):
        log_activity("Admin Logout", f"Signed out {session.get('admin_username', 'admin')}")
    if device_id:
        try:
            with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
                conn.execute(
                    "UPDATE device_sessions SET is_logged_in = 0, last_action = ? WHERE device_id = ?",
                    ("Admin Logout", device_id),
                )
                conn.commit()
        except sqlite3.Error:
            pass
    session.pop("is_admin", None)
    session.pop("admin_username", None)
    flash("You have been logged out.", "info")
    return redirect(url_for("home"))


@app.route("/admin")
@admin_required
def admin_dashboard():
    cutoff_dt = _ist_now() - timedelta(minutes=15)
    with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        devices = [
            dict(r) for r in conn.execute(
                "SELECT * FROM device_sessions LIMIT 200"
            ).fetchall()
        ]
        logs = [
            dict(r) for r in conn.execute(
                "SELECT * FROM activity_logs ORDER BY id DESC LIMIT 250"
            ).fetchall()
        ]
        total_events = conn.execute("SELECT COUNT(*) FROM activity_logs").fetchone()[0]
        unique_ips = conn.execute("SELECT COUNT(DISTINCT ip_address) FROM device_sessions").fetchone()[0]
        action_rows = conn.execute(
            "SELECT action, COUNT(*) AS cnt FROM activity_logs GROUP BY action ORDER BY cnt DESC LIMIT 8"
        ).fetchall()
        device_rows = conn.execute(
            "SELECT device_type, COUNT(*) AS cnt FROM device_sessions GROUP BY device_type ORDER BY cnt DESC"
        ).fetchall()

    for d in devices:
        parsed_last = _parse_ts(d.get("last_seen"))
        d["_sort_ts"] = parsed_last.timestamp() if parsed_last else 0
        d["is_active_now"] = bool(parsed_last and parsed_last.astimezone(IST) >= cutoff_dt)
        d["last_seen"] = _to_ist_display(d.get("last_seen"))
        d["first_seen"] = _to_ist_display(d.get("first_seen"))
    devices.sort(key=lambda x: x["_sort_ts"], reverse=True)

    for log in logs:
        log["timestamp"] = _to_ist_display(log.get("timestamp"))

    active_devices = sum(1 for d in devices if d["is_active_now"])
    logged_in_devices = sum(1 for d in devices if d.get("is_logged_in"))
    yt_key = os.environ.get("YOUTUBE_API_KEY", "").strip()

    return render_template(
        "admin.html",
        devices=devices,
        logs=logs,
        active_devices=active_devices,
        logged_in_devices=logged_in_devices,
        total_devices=len(devices),
        unique_ips=unique_ips,
        total_events=total_events,
        api_configured=bool(yt_key),
        api_key_masked=mask_secret(yt_key),
        admin_username=session.get("admin_username", "admin"),
        env_path=ENV_PATH,
        current_ist=_fmt_ts(),
        action_chart={r["action"]: r["cnt"] for r in action_rows},
        device_chart={r["device_type"]: r["cnt"] for r in device_rows},
    )


@app.route("/admin/api-key", methods=["POST"])
@admin_required
def admin_update_api_key():
    new_key = request.form.get("youtube_api_key", "").strip()
    if not new_key:
        flash("Please enter a valid YouTube Data API v3 key.", "danger")
        return redirect(url_for("admin_dashboard"))
    save_env_key("YOUTUBE_API_KEY", new_key)
    log_activity("Updated API Key", f"YOUTUBE_API_KEY saved ({mask_secret(new_key)})")
    flash("YouTube API key saved to .env and activated immediately!", "success")
    return redirect(url_for("admin_dashboard"))


@app.route("/admin/clear-logs", methods=["POST"])
@admin_required
def admin_clear_logs():
    with sqlite3.connect(ACTIVITY_DB_PATH) as conn:
        conn.execute("DELETE FROM activity_logs")
        conn.commit()
    log_activity("Cleared Logs", "Admin cleared activity history")
    flash("Activity logs cleared.", "info")
    return redirect(url_for("admin_dashboard"))

@app.route('/about')
def about():
    return render_template('about.html')

@app.route('/contact')
def contact():
    return render_template('contact.html')

@app.route('/category')
def category():
    return render_template('category.html')


@app.route('/upload')
def upload():
    return render_template('upload.html')

@app.route('/imageupload')
def imageupload():
    return render_template('imageupload.html')



def batch_predict_toxicity(comments, batch_size=INFERENCE_BATCH_SIZE):
    """Run fast, low-memory batched inference without Keras predict() overhead."""
    if not comments:
        return np.empty((0, len(categories)), dtype=np.float32)

    all_preds = []
    for start in range(0, len(comments), batch_size):
        chunk = comments[start:start + batch_size]
        vec = loaded_vectorizer(tf.constant(chunk, dtype=tf.string))
        preds = loaded_model(vec, training=False).numpy()
        all_preds.append(preds)
        del vec

    gc.collect()
    return np.vstack(all_preds)


def predict_toxicity(comment):
    """Predict toxicity of a single comment."""
    prediction = batch_predict_toxicity([comment])[0]
    return {categories[i]: round(float(prediction[i]), 4) for i in range(len(categories))}


def get_comments(video_id1, max_comments=MAX_YOUTUBE_COMMENTS):
    api_service_name = "youtube"
    api_version = "v3"

    # Read API key from environment variable
    developer_key = os.environ.get("YOUTUBE_API_KEY", "").strip()

    if not developer_key:
        raise RuntimeError("YOUTUBE_API_KEY environment variable is missing")

    youtube = build(
        api_service_name,
        api_version,
        developerKey=developer_key,
        cache_discovery=False,
    )

    comments = []
    next_page_token = None

    while len(comments) < max_comments:
        page_size = min(100, max_comments - len(comments))
        api_req = youtube.commentThreads().list(
            part="snippet",
            videoId=video_id1,
            maxResults=page_size,
            textFormat="plainText",
            pageToken=next_page_token,
        )

        response = api_req.execute()

        for item in response.get("items", []):
            snippet = item.get("snippet", {}).get("topLevelComment", {}).get("snippet", {})
            text = snippet.get("textDisplay", "")
            if text and text.strip():
                comments.append(text.strip())
                if len(comments) >= max_comments:
                    break

        next_page_token = response.get("nextPageToken")
        if not next_page_token:
            break

    return comments


def extract_video_id(url):
    url = (url or "").strip()
    if not url:
        return ""
    try:
        query = urlparse(url)
        host = (query.hostname or "").lower()
        if host == "youtu.be":
            return query.path.strip("/").split("/")[0]
        if host in ("www.youtube.com", "youtube.com", "m.youtube.com"):
            if query.path == "/watch":
                return parse_qs(query.query).get("v", [""])[0]
            parts = [p for p in query.path.split("/") if p]
            if len(parts) >= 2 and parts[0] in ("shorts", "embed", "live"):
                return parts[1]
        return url  # fallback if already a raw video ID
    except Exception:
        return url




@app.route("/predict", methods=["GET", "POST"])
def predict():
    if request.method == "POST":

        # 1. Get YouTube URL
        input_data = request.form.get("url", "").strip()

        if not input_data:
            flash("Please enter a YouTube video URL.")
            return redirect(url_for("predict"))

        # 2. Extract video ID
        video_id = extract_video_id(input_data)

        if not video_id:
            flash("Invalid YouTube video URL.")
            return redirect(url_for("predict"))

        # 3. Fetch comments using YouTube Data API
        try:
            comments = get_comments(video_id)

        except HttpError as e:
            print("YouTube API error:", e)
            log_activity("YouTube Scan Failed", f"API error for video {video_id}")
            flash("Unable to fetch YouTube comments. Check your API key, quota and video permissions.")
            return redirect(url_for("predict"))

        except Exception as e:
            print("Comment fetching error:", e)
            log_activity("YouTube Scan Failed", f"Error for video {video_id}: {e}")
            flash("An error occurred while fetching comments.")
            return redirect(url_for("predict"))

        if not comments:
            flash("No comments found for this video.")
            return redirect(url_for("predict"))

        clean_comments = [c.strip() for c in comments if isinstance(c, str) and c.strip()]
        if not clean_comments:
            flash("No usable comments found for this video.", "info")
            return redirect(url_for("predict"))

        # 4. Toxicity analysis configuration
        TOXIC_THRESHOLD = 0.50

        selected_cats = [
            "Severe Toxic",
            "Obscene",
            "Threat",
            "Insult",
            "Identity Hate"
        ]

        results = []
        total_count = len(clean_comments)

        cat_counts = {cat: 0 for cat in categories}
        selected_overall_count = 0

        # 5. Batched TensorFlow inference (fast & low memory on Render)
        try:
            predictions = batch_predict_toxicity(clean_comments)
        except Exception as e:
            print("Prediction error:", e)
            log_activity("YouTube Scan Failed", f"Model error for video {video_id}: {e}")
            flash("An error occurred while scoring comments. Please try again.", "danger")
            return redirect(url_for("predict"))

        for comment, prediction in zip(clean_comments, predictions):
            scores = {
                categories[i]: round(float(prediction[i]), 2)
                for i in range(len(categories))
            }

            # Category-wise toxicity counts
            for cat, score in scores.items():
                if score >= TOXIC_THRESHOLD:
                    cat_counts[cat] += 1

            # Overall toxicity count
            if any(
                scores[cat] >= TOXIC_THRESHOLD
                for cat in selected_cats
            ):
                selected_overall_count += 1

            # Sentiment analysis
            polarity = TextBlob(comment).sentiment.polarity

            sentiment = (
                "Positive" if polarity > 0
                else "Negative" if polarity < 0
                else "Neutral"
            )

            results.append({
                "comment": comment,
                "toxicity": scores,
                "sentiment": sentiment
            })

        # 6. Calculate percentages
        if total_count > 0:

            cat_percentages = {
                cat: round(
                    (cat_counts[cat] / total_count) * 100, 2
                )
                for cat in categories
            }

            overall_percentage = round(
                (selected_overall_count / total_count) * 100, 2
            )

        else:
            cat_percentages = {
                cat: 0.0 for cat in categories
            }

            overall_percentage = 0.0

        # 7. Display results
        log_activity(
            "Scanned YouTube Video",
            f"Video {video_id} · {total_count} comments · {overall_percentage}% flagged",
        )
        return render_template(
            "contact.html",
            results=results,
            res=1,
            youtube_url=input_data,
            total_count=total_count,
            toxic_threshold=TOXIC_THRESHOLD,
            selected_cats=selected_cats,
            cat_counts=cat_counts,
            cat_percentages=cat_percentages,
            overall_count=selected_overall_count,
            overall_percentage=overall_percentage
        )

    return render_template("contact.html", res=0)





@app.route('/upload/csv', methods=['GET', 'POST'])
def upload_file():
    if request.method == 'POST':
        file = request.files.get('file')

        if not file or file.filename == '':
            return "No file uploaded"

        # Read the uploaded CSV file
        data = pd.read_csv(file)

        # Remove extra spaces from column names
        data.columns = data.columns.str.strip()

        # Display available columns
        print("CSV columns:", data.columns.tolist())

        # Find comment column (case-insensitive)
        comment_column = next(
            (col for col in data.columns
             if col.lower() == 'comment'),
            None
        )

        if comment_column is None:
            return "CSV file must contain a 'comment' column."

        comments = data[comment_column].dropna().astype(str).tolist()

        # Classify each comment using TextBlob
        sentiments = []

        for comment in comments:
            blob = TextBlob(comment)
            polarity = blob.sentiment.polarity

            if polarity > 0:
                sentiment = 'Positive'
            elif polarity < 0:
                sentiment = 'Negative'
            else:
                sentiment = 'Neutral'

            sentiments.append((comment, sentiment))

        log_activity(
            "Uploaded Sentiment CSV",
            f"File '{file.filename}' · {len(sentiments)} comments analyzed",
        )
        return render_template('upload.html', comments=sentiments)

    return render_template('upload.html')





@app.route("/upload1", methods=["GET", "POST"])
def upload1():
    if request.method == "POST":
        file = request.files.get('file')

        if not file or file.filename == '':
            return render_template(
                "SocialMedia.html",
                error="No file uploaded",
                comments=[]
            )

        if not file.filename.lower().endswith('.csv'):
            return render_template(
                "SocialMedia.html",
                error="File must be a .csv",
                comments=[]
            )

        # Read CSV file
        df = pd.read_csv(file)

        # Clean column names
        df.columns = df.columns.astype(str).str.strip()

        print("CSV columns:", df.columns.tolist())

        # Find comment column (case-insensitive)
        comment_column = next(
            (col for col in df.columns if col.lower() == "comment"),
            None
        )

        if comment_column is None:
            return render_template(
                "SocialMedia.html",
                error=f"CSV must contain a comment column. Found: {df.columns.tolist()}",
                comments=[]
            )

        clean_comments = [
            c.strip() for c in df[comment_column]
            if isinstance(c, str) and c.strip()
        ][:MAX_CSV_COMMENTS]

        toxic_comments = []
        if clean_comments:
            try:
                predictions = batch_predict_toxicity(clean_comments)
            except Exception as e:
                print("CSV batch prediction error:", e)
                log_activity("Toxicity CSV Failed", f"Model error for '{file.filename}': {e}")
                return render_template(
                    "SocialMedia.html",
                    error="An error occurred while analyzing the CSV file.",
                    comments=[],
                    res=0,
                )

            for comment, prediction in zip(clean_comments, predictions):
                if any(p > 0.5 for p in prediction):
                    scored = {
                        categories[i]: round(float(prediction[i]), 2)
                        for i in range(len(categories))
                    }
                    toxic_comments.append((comment, scored))

        log_activity(
            "Uploaded Toxicity CSV",
            f"File '{file.filename}' · {len(toxic_comments)} toxic comments flagged",
        )
        return render_template(
            "SocialMedia.html",
            comments=toxic_comments,
            res=1
        )

    return render_template("SocialMedia.html", comments=[], res=0)



if __name__ == "__main__":
    app.run(debug=True, use_reloader=False)