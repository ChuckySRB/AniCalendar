import requests
from src.graphql import get_user_medialists_query
from src.google import add_anime_event, get_calendar_service
from src.data import AiringListData
from datetime import datetime

ANILIST_URL = 'https://graphql.anilist.co'

def get_user_medialist(USER: str):
    query = get_user_medialists_query(USER)
    response = requests.post(ANILIST_URL, json={'query': query})
    data = response.json()
    return data


def get_start_timestamp(media):
    """
    Returns the first episode's airing timestamp if AniList has a schedule,
    otherwise 19:00 on the start date. Returns None if the start date is
    incomplete (AniList often only knows the year/month for upcoming shows).
    """
    schedule = media["airingSchedule"]["nodes"]
    if schedule and schedule[0]["airingAt"]:
        return schedule[0]["airingAt"]
    start = media["startDate"] or {}
    if start.get("year") and start.get("month") and start.get("day"):
        return int(datetime(start["year"], start["month"], start["day"], 19, 0).timestamp())
    return None


def add_airing_anime_to_calendar(USER: str, SEASON: str, YEAR: int):
    calendar_service = get_calendar_service()
    data = get_user_medialist(USER)
    airinglist_data = AiringListData(data, SEASON, YEAR)
    for media in airinglist_data.airing_anilist:
        
        title = media["title"]["english"] or media["title"]["romaji"]
        anilist_id = media["id"]
        schedule = media["airingSchedule"]["nodes"]
        start_timestamp = get_start_timestamp(media)
        if start_timestamp is None:
            print(f"Skipping: {title} has no airing schedule or exact start date yet (AniList: {media['startDate']}).")
            continue
        have_airing_time =  "true" if schedule and schedule[0]["airingAt"] else "false"
        total_episodes = media["episodes"] or (schedule[-1]["episode"] if schedule else None) or 12  # Default to 12 if unknown

        add_anime_event(
            calendar_service,
            anime_title=title,
            start_timestamp=start_timestamp,
            total_episodes=total_episodes,
            anilist_id=anilist_id,
            have_airing_time=have_airing_time
        )