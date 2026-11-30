export type Gender = 'male' | 'female' | 'other' | 'unknown';
export type Privacy = 'public' | 'limited' | 'private';
export type ParentType = 'biological' | 'adoptive' | 'step' | 'foster' | 'guardian';
export type UnionStatus = 'married' | 'divorced' | 'separated' | 'widowed' | 'partnership' | 'engaged' | 'annulled';
export type Role = 'public' | 'viewer' | 'editor' | 'admin';

export interface Person {
  id: string;
  first_name: string;
  middle_name: string;
  last_name: string;
  legal_name: string;
  nickname: string;
  alt_names: string;
  gender: Gender;
  birth_date: string | null;
  death_date: string | null;
  is_living: boolean;
  birth_place: string;
  current_location: string;
  nationality: string;
  occupation: string;
  biography: string;
  notes: string;
  branch: string;
  photo_id: string | null;
  privacy: Privacy;
  /** child number among their parents' children, 1 = eldest */
  birth_order?: number | null;
  is_demo: boolean;
  version: number;
  updated_at?: string;
  _access?: 'full' | 'limited' | 'private';
  _pending?: boolean; // local-only: has unsynchronised offline edits
}

export interface ParentChild { id: string; parent_id: string; child_id: string; type: ParentType; notes?: string; _pending?: boolean }

export interface Union {
  id: string;
  partner1_id: string;
  partner2_id: string;
  status: UnionStatus;
  marriage_date: string | null;
  marriage_place: string;
  end_date: string | null;
  notes: string;
  version: number;
  _pending?: boolean;
}

export interface FamilyEvent {
  id: string;
  person_id: string | null;
  type: 'migration' | 'milestone' | 'education' | 'career' | 'residence' | 'other';
  title: string;
  event_date: string | null;
  place: string;
  description: string;
  _pending?: boolean;
}

export interface Settings { siteName: string; tagline: string; hideLivingFromPublic: boolean; allowPublicView: boolean; positions?: Record<string, [number, number]> }

export interface TreeData {
  persons: Person[];
  parentChild: ParentChild[];
  unions: Union[];
  events: FamilyEvent[];
  settings: Settings;
  viewerRole: Role;
  generatedAt: string;
}

export interface User { id: string; email: string; display_name: string; role: Exclude<Role, 'public'>; person_id: string | null }
