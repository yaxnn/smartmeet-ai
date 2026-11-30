import type {
  ActionItemSource,
  MeetingCategory,
  MeetingStatus,
  Participant,
  SummaryStatus,
  TranscriptionStatus,
} from '@/types/meeting';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      meetings: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          category: MeetingCategory;
          status: MeetingStatus;
          meeting_date: string;
          duration_minutes: number;
          audio_file_name: string;
          media_storage_bucket: string;
          media_storage_path: string;
          media_format: string;
          media_mime_type: string;
          media_size_bytes: number;
          media_duration_seconds: number | null;
          transcription_status: TranscriptionStatus;
          transcription_error: string;
          transcription_model: string;
          transcription_language: string;
          transcript_text: string;
          transcribed_at: string | null;
          summary_status: SummaryStatus;
          summary_error: string;
          summary_model: string;
          summarized_at: string | null;
          participants: Participant[];
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          category?: MeetingCategory;
          status?: MeetingStatus;
          meeting_date?: string;
          duration_minutes?: number;
          audio_file_name?: string;
          media_storage_bucket?: string;
          media_storage_path?: string;
          media_format?: string;
          media_mime_type?: string;
          media_size_bytes?: number;
          media_duration_seconds?: number | null;
          transcription_status?: TranscriptionStatus;
          transcription_error?: string;
          transcription_model?: string;
          transcription_language?: string;
          transcript_text?: string;
          transcribed_at?: string | null;
          summary_status?: SummaryStatus;
          summary_error?: string;
          summary_model?: string;
          summarized_at?: string | null;
          participants?: Participant[];
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          category?: MeetingCategory;
          status?: MeetingStatus;
          meeting_date?: string;
          duration_minutes?: number;
          audio_file_name?: string;
          media_storage_bucket?: string;
          media_storage_path?: string;
          media_format?: string;
          media_mime_type?: string;
          media_size_bytes?: number;
          media_duration_seconds?: number | null;
          transcription_status?: TranscriptionStatus;
          transcription_error?: string;
          transcription_model?: string;
          transcription_language?: string;
          transcript_text?: string;
          transcribed_at?: string | null;
          summary_status?: SummaryStatus;
          summary_error?: string;
          summary_model?: string;
          summarized_at?: string | null;
          participants?: Participant[];
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'meetings_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      transcripts: {
        Row: {
          id: string;
          meeting_id: string;
          speaker_name: string;
          speaker_role: string;
          timestamp_label: string;
          segment_order: number;
          start_ms: number;
          end_ms: number;
          content: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          speaker_name: string;
          speaker_role?: string;
          timestamp_label?: string;
          segment_order?: number;
          start_ms?: number;
          end_ms?: number;
          content: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          speaker_name?: string;
          speaker_role?: string;
          timestamp_label?: string;
          segment_order?: number;
          start_ms?: number;
          end_ms?: number;
          content?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transcripts_meeting_id_fkey';
            columns: ['meeting_id'];
            isOneToOne: false;
            referencedRelation: 'meetings';
            referencedColumns: ['id'];
          },
        ];
      };
      summaries: {
        Row: {
          id: string;
          meeting_id: string;
          preview_text: string;
          executive_summary: string[];
          key_decisions: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          preview_text?: string;
          executive_summary?: string[];
          key_decisions?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          preview_text?: string;
          executive_summary?: string[];
          key_decisions?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'summaries_meeting_id_fkey';
            columns: ['meeting_id'];
            isOneToOne: true;
            referencedRelation: 'meetings';
            referencedColumns: ['id'];
          },
        ];
      };
      action_items: {
        Row: {
          id: string;
          meeting_id: string;
          task: string;
          owner_name: string;
          due_date_label: string;
          completed: boolean;
          source: ActionItemSource;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          meeting_id: string;
          task: string;
          owner_name?: string;
          due_date_label?: string;
          completed?: boolean;
          source?: ActionItemSource;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          meeting_id?: string;
          task?: string;
          owner_name?: string;
          due_date_label?: string;
          completed?: boolean;
          source?: ActionItemSource;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'action_items_meeting_id_fkey';
            columns: ['meeting_id'];
            isOneToOne: false;
            referencedRelation: 'meetings';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      replace_meeting_transcription: {
        Args: {
          p_meeting_id: string;
          p_model: string;
          p_language: string;
          p_transcript_text: string;
          p_duration_seconds?: number;
          p_segments?: Json;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];
export type MeetingRow = Database['public']['Tables']['meetings']['Row'];
export type TranscriptRow = Database['public']['Tables']['transcripts']['Row'];
export type SummaryRow = Database['public']['Tables']['summaries']['Row'];
export type ActionItemRow = Database['public']['Tables']['action_items']['Row'];
