// Version 3 additional projections. No provider client, credentials or writes.
// This is a reviewed subset of account data, not a complete-account export.
type FieldType = 'text' | 'number' | 'boolean' | 'coaching' | 'uuids';
export interface PersonalExportSpec {
  owner: string;
  key: string;
  fields: Readonly<Record<string, FieldType>>;
  parent?: readonly [string, string, string];
}
export const PERSONAL_EXPORT_SPECS: Readonly<Record<string, PersonalExportSpec>> = {
  "activity_notifications": {
    "owner": "recipient_profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "event_type": "text",
      "source_kind": "text",
      "read_at": "text",
      "created_at": "text"
    }
  },
  "activity_preferences": {
    "owner": "profile_id",
    "key": "profile_id",
    "fields": {
      "family_activity": "boolean",
      "circle_activity": "boolean",
      "prayer_activity": "boolean",
      "encouragement_activity": "boolean",
      "sermon_activity": "boolean",
      "updated_at": "text"
    }
  },
  "beta_feedback": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "feedback_type": "text",
      "description": "text",
      "screen_context": "text",
      "include_history": "boolean",
      "status": "text",
      "created_at": "text"
    }
  },
  "bible_bookmarks": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "verse_start": "number",
      "verse_end": "number",
      "label": "text",
      "created_at": "text"
    }
  },
  "bible_chapter_notes": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "theme": "text",
      "key_people": "text",
      "repeated_words": "text",
      "commands": "text",
      "promises": "text",
      "questions": "text",
      "observations": "text",
      "application": "text",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "bible_highlights": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "verse_start": "number",
      "verse_end": "number",
      "color_key": "text",
      "selected_text": "text",
      "token_start": "number",
      "token_end": "number",
      "start_offset": "number",
      "end_offset": "number",
      "created_at": "text"
    }
  },
  "bible_keywords": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "name": "text",
      "color_key": "text",
      "mark_style": "text",
      "symbol": "text",
      "description": "text",
      "created_at": "text"
    }
  },
  "bible_keyword_marks": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "keyword_id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "verse": "number",
      "start_offset": "number",
      "end_offset": "number",
      "selected_text": "text",
      "token_start": "number",
      "token_end": "number",
      "created_at": "text",
      "updated_at": "text"
    },
    "parent": [
      "keyword_id",
      "bible_keywords",
      "id"
    ]
  },
  "bible_notes": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "verse_start": "number",
      "verse_end": "number",
      "note_type": "text",
      "title": "text",
      "content": "text",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "bible_reading_history": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "translation": "text",
      "book": "text",
      "chapter": "number",
      "verse": "number",
      "scroll_position": "number",
      "updated_at": "text"
    }
  },
  "catechism_progress": {
    "owner": "family_profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "family_profile_id": "text",
      "catechism_type": "text",
      "question_number": "number",
      "question": "text",
      "answer": "text",
      "scripture_basis": "text",
      "explanation": "text",
      "discussion_question": "text",
      "family_application": "text",
      "prayer": "text",
      "completed": "boolean",
      "completed_at": "text",
      "created_at": "text"
    }
  },
  "conversation_practice": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "scenario": "text",
      "objection": "text",
      "user_response": "text",
      "coaching": "coaching",
      "created_at": "text"
    }
  },
  "current_studies": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "study_name": "text",
      "created_at": "text"
    }
  },
  "daily_checkins": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "mood": "text",
      "context_text": "text",
      "remember_context": "boolean",
      "created_at": "text"
    }
  },
  "growth_areas": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "area": "text",
      "created_at": "text"
    }
  },
  "legacy_designated_persons": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "person_label": "text",
      "person_email": "text",
      "relationship": "text",
      "selected_record_ids": "uuids",
      "conditions": "text",
      "status": "text",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "life_areas": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "area": "text",
      "created_at": "text"
    }
  },
  "life_stages": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "stage": "text",
      "created_at": "text"
    }
  },
  "notification_preferences": {
    "owner": "profile_id",
    "key": "id",
    "fields": {
      "id": "text",
      "together_notifications": "boolean",
      "church_notifications": "boolean",
      "quiet_hours_start": "text",
      "quiet_hours_end": "text",
      "sunday_mode": "boolean",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "prayer_sessions": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "prayer_id": "text",
      "prayed_at": "text",
      "created_at": "text"
    },
    "parent": [
      "prayer_id",
      "prayers",
      "id"
    ]
  },
  "prayer_updates": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "prayer_id": "text",
      "body": "text",
      "update_type": "text",
      "created_at": "text"
    },
    "parent": [
      "prayer_id",
      "prayers",
      "id"
    ]
  },
  "prodigal_journey": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "nickname": "text",
      "relationship": "text",
      "current_situation": "text",
      "past_conversations": "text",
      "related_scripture": "text",
      "reflection": "text",
      "active": "boolean",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "prodigal_updates": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "prodigal_id": "text",
      "body": "text",
      "created_at": "text"
    },
    "parent": [
      "prodigal_id",
      "prodigal_journey",
      "id"
    ]
  },
  "push_preferences": {
    "owner": "profile_id",
    "key": "profile_id",
    "fields": {
      "push_enabled": "boolean",
      "updated_at": "text"
    }
  },
  "reach_prayer_updates": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "reach_person_id": "text",
      "body": "text",
      "created_at": "text"
    },
    "parent": [
      "reach_person_id",
      "reach_people",
      "id"
    ]
  },
  "sermon_transcripts": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "recording_id": "text",
      "status": "text",
      "transcript": "text",
      "part_count": "number",
      "created_at": "text",
      "updated_at": "text"
    }
  },
  "sermon_transcript_parts": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "recording_id": "text",
      "part_index": "number",
      "text": "text",
      "created_at": "text"
    },
    "parent": [
      "recording_id",
      "sermon_transcripts",
      "recording_id"
    ]
  },
  "walks": {
    "owner": "user_id",
    "key": "id",
    "fields": {
      "id": "text",
      "passage_reference": "text",
      "reading_objective": "text",
      "observation_prompt": "text",
      "estimated_minutes": "number",
      "status": "text",
      "started_at": "text",
      "finished_at": "text",
      "created_at": "text",
      "walk_date": "text"
    }
  }
};
const COACHING_FIELDS = ['what_you_addressed_well', 'what_you_may_have_missed', 'listening',
  'gospel_connection', 'scripture_to_study', 'apologetics_resources'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function personalExportSelection(spec: PersonalExportSpec): string {
  return [...new Set([spec.key, spec.owner, ...Object.keys(spec.fields)])].join(',');
}
export function sanitizePersonalExport(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const spec = PERSONAL_EXPORT_SPECS[table];
  if (!spec) throw new Error('data_export_unavailable');
  return rows.map(row => Object.fromEntries(Object.entries(spec.fields).map(([field, type]) => {
    if (!Object.prototype.hasOwnProperty.call(row, field)) throw new Error('data_export_unavailable');
    const value = row[field];
    if (value === null) return [field, null];
    if (type === 'coaching') {
      if (typeof value !== 'object' || Array.isArray(value)) throw new Error('data_export_unavailable');
      const object = value as Record<string, unknown>;
      const entries = COACHING_FIELDS.filter(key => Object.prototype.hasOwnProperty.call(object, key)).map(key => {
        if (object[key] !== null && typeof object[key] !== 'string') throw new Error('data_export_unavailable');
        return [key, object[key]];
      });
      return [field, Object.fromEntries(entries)];
    }
    if (type === 'uuids') {
      if (!Array.isArray(value) || !value.every(id => typeof id === 'string' && UUID.test(id))) throw new Error('data_export_unavailable');
      return [field, [...value]];
    }
    const valid = type === 'text' ? typeof value === 'string' :
      type === 'number' ? typeof value === 'number' && Number.isSafeInteger(value) : typeof value === 'boolean';
    if (!valid) throw new Error('data_export_unavailable');
    return [field, value];
  })));
}
