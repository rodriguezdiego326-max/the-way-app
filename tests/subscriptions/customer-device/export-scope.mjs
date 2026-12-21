// Derived from the exact reviewed native export sources. No writes are included.
export const personalExportOwners = Object.freeze({
  "activity_notifications": "recipient_profile_id",
  "activity_preferences": "profile_id",
  "beta_feedback": "profile_id",
  "bible_bookmarks": "user_id",
  "bible_chapter_notes": "user_id",
  "bible_highlights": "user_id",
  "bible_keywords": "user_id",
  "bible_keyword_marks": "user_id",
  "bible_notes": "user_id",
  "bible_reading_history": "user_id",
  "catechism_progress": "family_profile_id",
  "conversation_practice": "user_id",
  "current_studies": "profile_id",
  "daily_checkins": "user_id",
  "growth_areas": "profile_id",
  "legacy_designated_persons": "profile_id",
  "life_areas": "profile_id",
  "life_stages": "profile_id",
  "notification_preferences": "profile_id",
  "prayer_sessions": "user_id",
  "prayer_updates": "user_id",
  "prodigal_journey": "user_id",
  "prodigal_updates": "user_id",
  "push_preferences": "profile_id",
  "reach_prayer_updates": "user_id",
  "sermon_transcripts": "user_id",
  "sermon_transcript_parts": "user_id",
  "walks": "user_id"
});
export const personalExportColumns = Object.freeze({
  "activity_notifications": [
    "id",
    "recipient_profile_id",
    "event_type",
    "source_kind",
    "read_at",
    "created_at"
  ],
  "activity_preferences": [
    "profile_id",
    "family_activity",
    "circle_activity",
    "prayer_activity",
    "encouragement_activity",
    "sermon_activity",
    "updated_at"
  ],
  "beta_feedback": [
    "id",
    "profile_id",
    "feedback_type",
    "description",
    "screen_context",
    "include_history",
    "status",
    "created_at"
  ],
  "bible_bookmarks": [
    "id",
    "user_id",
    "translation",
    "book",
    "chapter",
    "verse_start",
    "verse_end",
    "label",
    "created_at"
  ],
  "bible_chapter_notes": [
    "id",
    "user_id",
    "translation",
    "book",
    "chapter",
    "theme",
    "key_people",
    "repeated_words",
    "commands",
    "promises",
    "questions",
    "observations",
    "application",
    "created_at",
    "updated_at"
  ],
  "bible_highlights": [
    "id",
    "user_id",
    "translation",
    "book",
    "chapter",
    "verse_start",
    "verse_end",
    "color_key",
    "selected_text",
    "token_start",
    "token_end",
    "start_offset",
    "end_offset",
    "created_at"
  ],
  "bible_keywords": [
    "id",
    "user_id",
    "name",
    "color_key",
    "mark_style",
    "symbol",
    "description",
    "created_at"
  ],
  "bible_keyword_marks": [
    "id",
    "user_id",
    "keyword_id",
    "translation",
    "book",
    "chapter",
    "verse",
    "start_offset",
    "end_offset",
    "selected_text",
    "token_start",
    "token_end",
    "created_at",
    "updated_at"
  ],
  "bible_notes": [
    "id",
    "user_id",
    "translation",
    "book",
    "chapter",
    "verse_start",
    "verse_end",
    "note_type",
    "title",
    "content",
    "created_at",
    "updated_at"
  ],
  "bible_reading_history": [
    "id",
    "user_id",
    "translation",
    "book",
    "chapter",
    "verse",
    "scroll_position",
    "updated_at"
  ],
  "catechism_progress": [
    "id",
    "family_profile_id",
    "catechism_type",
    "question_number",
    "question",
    "answer",
    "scripture_basis",
    "explanation",
    "discussion_question",
    "family_application",
    "prayer",
    "completed",
    "completed_at",
    "created_at"
  ],
  "conversation_practice": [
    "id",
    "user_id",
    "scenario",
    "objection",
    "user_response",
    "coaching",
    "created_at"
  ],
  "current_studies": [
    "id",
    "profile_id",
    "study_name",
    "created_at"
  ],
  "daily_checkins": [
    "id",
    "user_id",
    "mood",
    "context_text",
    "remember_context",
    "created_at"
  ],
  "growth_areas": [
    "id",
    "profile_id",
    "area",
    "created_at"
  ],
  "legacy_designated_persons": [
    "id",
    "profile_id",
    "person_label",
    "person_email",
    "relationship",
    "selected_record_ids",
    "conditions",
    "status",
    "created_at",
    "updated_at"
  ],
  "life_areas": [
    "id",
    "profile_id",
    "area",
    "created_at"
  ],
  "life_stages": [
    "id",
    "profile_id",
    "stage",
    "created_at"
  ],
  "notification_preferences": [
    "id",
    "profile_id",
    "together_notifications",
    "church_notifications",
    "quiet_hours_start",
    "quiet_hours_end",
    "sunday_mode",
    "created_at",
    "updated_at"
  ],
  "prayer_sessions": [
    "id",
    "user_id",
    "prayer_id",
    "prayed_at",
    "created_at"
  ],
  "prayer_updates": [
    "id",
    "user_id",
    "prayer_id",
    "body",
    "update_type",
    "created_at"
  ],
  "prodigal_journey": [
    "id",
    "user_id",
    "nickname",
    "relationship",
    "current_situation",
    "past_conversations",
    "related_scripture",
    "reflection",
    "active",
    "created_at",
    "updated_at"
  ],
  "prodigal_updates": [
    "id",
    "user_id",
    "prodigal_id",
    "body",
    "created_at"
  ],
  "push_preferences": [
    "profile_id",
    "push_enabled",
    "updated_at"
  ],
  "reach_prayer_updates": [
    "id",
    "user_id",
    "reach_person_id",
    "body",
    "created_at"
  ],
  "sermon_transcripts": [
    "id",
    "user_id",
    "recording_id",
    "status",
    "transcript",
    "part_count",
    "created_at",
    "updated_at"
  ],
  "sermon_transcript_parts": [
    "id",
    "user_id",
    "recording_id",
    "part_index",
    "text",
    "created_at"
  ],
  "walks": [
    "id",
    "user_id",
    "passage_reference",
    "reading_objective",
    "observation_prompt",
    "estimated_minutes",
    "status",
    "started_at",
    "finished_at",
    "created_at",
    "walk_date"
  ]
});
