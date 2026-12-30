import CommunityReportAction from '@/components/CommunityReportAction';
import { useEffect, useRef, useState } from 'react';
import {
  Users, BookOpen, MessageCircle, Scroll, Landmark, Heart,
  ChevronRight, Plus, X, Sparkles, Info, Shield,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { vibrate } from '@/lib/utils';
import { recommendFamilyWalk, type FamilyWalkRecommendation } from '@/lib/familyEngine';
import type { FamilyProfile, FamilyMember, AgeRange } from '@/lib/familyTypes';
import FamilyWalkScreen from '@/screens/FamilyWalkScreen';
import ChildAskedScreen from '@/screens/ChildAskedScreen';
import CatechismScreen from '@/screens/CatechismScreen';
import FamilyJourneyScreen from '@/screens/FamilyJourneyScreen';
import ParentGuideScreen from '@/screens/ParentGuideScreen';
import type { ChildAskedHandoff } from '@/lib/askHandoff';
import FamilyPrayerScreen from '@/screens/FamilyPrayerScreen';
import EditFamilyMemberScreen from '@/screens/EditFamilyMemberScreen';
import FamilyMemberFields from '@/components/FamilyMemberFields';
import FamilyAdultsPanel from '@/components/family/FamilyAdultsPanel';
import FamilyInviteAdult from '@/components/family/FamilyInviteAdult';
import FamilyJoinForm from '@/components/family/FamilyJoinForm';
import { createFamilyProfile, familyErrorMessage } from '@/lib/familyAccountEngine';
import PullToRefresh from '@/components/PullToRefresh';
import { useLanguage } from '@/lib/i18n';

type SubView = 'main' | 'walk' | 'child_asked' | 'catechism' | 'journey' | 'parent_guide' | 'family_prayer' | 'invite_adult' | 'join';

interface FamilyScreenProps {
  onClose: () => void;
  onAskHandoff: (handoff: ChildAskedHandoff) => void;
  onOpenSermonDiscussions: () => void;
}

export default function FamilyScreen({ onClose, onAskHandoff, onOpenSermonDiscussions }: FamilyScreenProps) {
  const [subView, setSubView] = useState<SubView>('main');
  const [familyProfile, setFamilyProfile] = useState<FamilyProfile | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [walkRec, setWalkRec] = useState<FamilyWalkRecommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreateFamily, setShowCreateFamily] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);
  const [familyLoadError, setFamilyLoadError] = useState(false);

  // New family form
  const [familyName, setFamilyName] = useState('');
  const [creatingFamily, setCreatingFamily] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const creatingRef = useRef(false);

  // New member form
  const [memberNickname, setMemberNickname] = useState('');
  const [memberAgeRange, setMemberAgeRange] = useState<AgeRange>('6-8');
  const [memberRelationship, setMemberRelationship] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const { language, t } = useLanguage();

  useEffect(() => {
    loadFamilyData();
  }, []);

  async function loadFamilyData() {
    setLoading(true);
    setFamilyLoadError(false);
    try {
      await fetchFamilyData();
    } catch (e) {
      console.error('[SOLAPATH] Error loading family data:', e instanceof Error ? e.message : e);
      setFamilyLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  async function fetchFamilyData() {
    const { data: profile, error } = await supabase
      .from('family_profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .maybeSingle();
    if (error) throw error;
    if (!profile) return;

    setFamilyProfile(profile as FamilyProfile);
    const { data: membs, error: membersError } = await supabase
      .from('family_members')
      .select('*')
      .eq('family_profile_id', profile.id)
      .order('created_at', { ascending: true });
    if (membersError) throw membersError;
    setMembers((membs as FamilyMember[]) || []);

    const { data: recentWalks, error: walksError } = await supabase
      .from('family_walks')
      .select('topic')
      .eq('family_profile_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (walksError) throw walksError;

    const rec = recommendFamilyWalk((recentWalks as { topic: string }[])?.map((w) => w.topic) || []);
    setWalkRec(rec);
  }

  async function createFamily() {
    if (creatingRef.current) return;
    creatingRef.current = true;
    vibrate(12);
    setCreatingFamily(true);
    setFamilyError(null);

    try {
      await createFamilyProfile(familyName.trim() || 'My Family');
      await loadFamilyData();
      setFamilyName('');
      setShowCreateFamily(false);
    } catch (e) {
      setFamilyError(familyErrorMessage(e));
    } finally {
      setCreatingFamily(false);
      creatingRef.current = false;
    }
  }

  async function addMember() {
    if (!familyProfile) return;
    vibrate(10);
    setAddingMember(true);
    setMemberError(null);

    const { data, error } = await supabase
      .from('family_members')
      .insert({
        family_profile_id: familyProfile.id,
        nickname: memberNickname.trim() || null,
        age_range: memberAgeRange,
        relationship: memberRelationship.trim() || null,
      })
      .select('*')
      .single();

    if (error || !data) {
      console.error('[SOLAPATH] Family member creation failed:', error?.message || 'No data returned');
      setMemberError('We couldn\'t add this family member. Please try again.');
      setAddingMember(false);
      return;
    }

    setMembers((prev) => [...prev, data as FamilyMember]);
    setMemberNickname('');
    setMemberRelationship('');
    setMemberAgeRange('6-8');
    setShowAddMember(false);
    setAddingMember(false);
  }

  // Sub-views
  if (subView === 'walk' && walkRec) {
    return <FamilyWalkScreen walk={walkRec} familyProfile={familyProfile} onBack={() => setSubView('main')} />;
  }
  if (subView === 'child_asked') {
    return <ChildAskedScreen members={members} onBack={() => setSubView('main')} onHelpMeAnswer={onAskHandoff} />;
  }
  if (subView === 'catechism') {
    return <CatechismScreen familyProfile={familyProfile} onBack={() => setSubView('main')} />;
  }
  if (subView === 'journey') {
    return <FamilyJourneyScreen familyProfile={familyProfile} onBack={() => setSubView('main')} />;
  }
  if (subView === 'parent_guide') {
    return <ParentGuideScreen onBack={() => setSubView('main')} />;
  }
  if (subView === 'family_prayer') {
    return <FamilyPrayerScreen familyProfile={familyProfile} onBack={() => setSubView('main')} />;
  }
  if (subView === 'invite_adult' && familyProfile) {
    return (
      <FamilyInviteAdult
        familyProfileId={familyProfile.id}
        familyName={familyProfile.family_name || 'My Family'}
        onBack={() => setSubView('main')}
      />
    );
  }
  if (subView === 'join') {
    return (
      <FamilyJoinForm
        onBack={() => setSubView('main')}
        onJoined={() => {
          setSubView('main');
          loadFamilyData();
        }}
      />
    );
  }

  // Create family form
  if (showCreateFamily) {
    return (
      <div className="app-container bg-ink-950 bg-parchment h-[100dvh] min-h-0 flex flex-col overflow-hidden">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setShowCreateFamily(false)} className="btn-ghost">
            <X size={20} />
          </button>
          <p className="ui-label">Create Family</p>
          <span className="w-10" />
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-6 animate-fade-in">
          <div className="flex flex-col gap-5">
            <div>
              <label className="text-sm text-ivory-400 mb-2 block">Family Name (optional)</label>
              <input
                autoFocus
                type="text"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                placeholder="My Family"
                className="input-field"
              />
              <p className="text-ivory-600 text-xs mt-2 leading-relaxed">
                Only adults you invite can see shared Family content. You do not need to use your real family name. Leave blank to use "My Family."
              </p>
            </div>
            {familyError && (
              <div className="premium-card p-3 border-error/30 animate-fade-in">
                <p className="text-error text-sm">{familyError}</p>
              </div>
            )}
          </div>
        </div>
        <div className="shrink-0 px-6 pt-3 nav-safe-padding">
          <button onClick={createFamily} disabled={creatingFamily} className="btn-primary w-full disabled:opacity-40">
            <Users size={18} />
            {creatingFamily ? 'Creating...' : 'Create Family Profile'}
          </button>
        </div>
      </div>
    );
  }

  if (editingMember) {
    return (
      <EditFamilyMemberScreen
        member={editingMember}
        onClose={() => setEditingMember(null)}
        onSaved={(updated) => {
          setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          setEditingMember(null);
        }}
        onDeleted={(memberId) => {
          setMembers((prev) => prev.filter((m) => m.id !== memberId));
          setEditingMember(null);
        }}
      />
    );
  }

  // Add member form
  if (showAddMember) {
    return (
      <div className="app-container bg-ink-950 bg-parchment h-[100dvh] min-h-0 flex flex-col overflow-hidden">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setShowAddMember(false)} className="btn-ghost">
            <X size={20} />
          </button>
          <p className="ui-label">Add Household Profile</p>
          <span className="w-10" />
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 pt-6 nav-safe-padding animate-fade-in">
          <div className="flex flex-col gap-5">
            <FamilyMemberFields
              nickname={memberNickname}
              onNicknameChange={setMemberNickname}
              ageRange={memberAgeRange}
              onAgeRangeChange={setMemberAgeRange}
              relationship={memberRelationship}
              onRelationshipChange={setMemberRelationship}
            />
            {memberError && (
              <div className="premium-card p-3 border-error/30 animate-fade-in">
                <p className="text-error text-sm">{memberError}</p>
              </div>
            )}
            <button onClick={addMember} disabled={addingMember} className="btn-primary w-full disabled:opacity-40">
              <Plus size={18} />
              {addingMember ? 'Adding...' : 'Add Household Profile'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // MAIN VIEW
  return (
    <div className="app-container bg-ink-950 bg-parchment h-[100dvh] min-h-0 flex flex-col overflow-hidden">
    <PullToRefresh onRefresh={fetchFamilyData} className="flex-1 min-h-0 nav-safe-padding">
      <header className="px-6 pt-14 safe-top">
        <div className="flex items-center justify-between">
          <button onClick={onClose} className="btn-ghost" aria-label="Close Family">
            <X size={20} />
          </button>
          <p className="ui-label animate-fade-in-down">SOLAPATH Family</p>
          <span className="w-10" />
        </div>
        <h1 className="font-serif text-4xl text-ivory-50 mt-6 tracking-tight">Family</h1>
        {familyProfile && (
          <p className="font-serif text-xl text-gold-300 mt-2">{familyProfile.family_name || 'My Family'}</p>
        )}
        <p className="text-ivory-500 text-sm mt-2 leading-relaxed">
          Disciple your household.
        </p>
      </header>

      <div className="px-6"><CommunityReportAction surface="family" /></div>
      {loading ? (
        <div className="px-6 mt-8">
          <div className="premium-card h-32 animate-pulse mb-3" />
          <div className="premium-card h-20 animate-pulse" />
        </div>
      ) : familyLoadError ? (
        <div className="px-6 mt-8 animate-fade-in-up">
          <div className="premium-card p-6 text-center">
            <p className="text-error text-sm mb-4">We couldn't load your Family. Please try again.</p>
            <button onClick={() => loadFamilyData()} className="btn-primary w-full">Retry</button>
          </div>
        </div>
      ) : !familyProfile ? (
        <div className="px-6 mt-8 animate-fade-in-up">
          <div className="premium-card p-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center mx-auto mb-4">
              <Users size={24} className="text-gold-300" />
            </div>
            <p className="text-ivory-200 text-sm font-medium mb-2">Create a Family Profile to begin</p>
            <p className="text-ivory-500 text-xs leading-relaxed mb-5">
              SOLAPATH Family helps your household disciple children through Scripture, prayer, catechism, and conversation. Family content is private to the authenticated adults you invite.
            </p>
            <button onClick={() => setShowCreateFamily(true)} className="btn-primary w-full">
              <Users size={18} />
              Create Family Profile
            </button>
            <button
              onClick={() => {
                vibrate(8);
                setSubView('join');
              }}
              className="btn-ghost w-full mt-3 min-h-[44px] border border-ink-700 rounded-xl"
            >
              Join a Family with an invite code
            </button>
          </div>

          <div className="flex items-start gap-2 mt-5 px-1">
            <Shield size={14} className="text-sage-400/60 shrink-0 mt-0.5" />
            <p className="text-ivory-600 text-xs leading-relaxed">
              Children's data is treated with heightened privacy. You can use Family features without entering a child's real name.
            </p>
          </div>
        </div>
      ) : (
        <div className="px-6 mt-6">
          {/* Tonight's Family Walk */}
          {walkRec && (
            <section className="animate-fade-in-up">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles size={14} className="text-gold-400" />
                <p className="ui-label">Tonight's Family Walk</p>
              </div>
              <button
                onClick={() => {
                  vibrate(12);
                  setSubView('walk');
                }}
                className="premium-card p-5 w-full text-left no-tap-highlight hover:border-gold-500/30 transition-all duration-300 group mb-2"
              >
                <div className="flex items-center gap-2 mb-1">
                  <BookOpen size={16} className="text-gold-400" />
                  <p className="text-xs uppercase tracking-[0.2em] text-gold-400/80 font-medium">
                    {t(walkRec.is_demo ? 'Demo Family Walk' : 'Family Walk')}
                  </p>
                </div>
                <h3 className="font-serif text-2xl text-ivory-50 mt-2 mb-1">{t(walkRec.topic)}</h3>
                <p className="text-ivory-400 text-sm">{walkRec.passage_reference}</p>
                <div className="flex items-center gap-1.5 text-ivory-500 text-xs mt-2">
                  <span>{walkRec.estimated_minutes} {language === 'es' ? 'minutos' : 'minutes'}</span>
                </div>
                {walkRec.reason && (
                  <p className="text-ivory-600 text-xs mt-2 italic">{t(walkRec.reason)}</p>
                )}
                <div className="flex items-center justify-end mt-3">
                  <ChevronRight size={16} className="text-ivory-600 group-hover:text-gold-300 transition-colors" />
                </div>
              </button>
            </section>
          )}

          <CommunityReportAction surface="family" kind="family_profiles" key={familyProfile.id} itemId={familyProfile.id}/>
          {/* Adults With Access */}
          <section className="mt-6 animate-fade-in-up" style={{ animationDelay: '0.03s' }}>
            <FamilyAdultsPanel
              familyProfileId={familyProfile.id}
              familyName={familyProfile.family_name || 'My Family'}
              onInviteAdult={() => setSubView('invite_adult')}
              onLeft={() => {
                setFamilyProfile(null);
                setMembers([]);
                setWalkRec(null);
              }}
            />
          </section>

          {/* Family Members */}
          <section className="mt-6 animate-fade-in-up" style={{ animationDelay: '0.05s' }}>
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="ui-label">Children & Household Profiles</p>
                <p className="text-ivory-600 text-xs mt-1 leading-relaxed">
                  These profiles do not sign into SOLAPATH. You can use nicknames instead of real names.
                </p>
              </div>
              <button
                onClick={() => setShowAddMember(true)}
                className="btn-ghost text-xs"
              >
                <Plus size={14} /> Add
              </button>
            </div>
            {members.length === 0 ? (
              <div className="premium-card p-4 text-center">
                <p className="text-ivory-500 text-xs">
                  No household profiles yet. Add a child's age range to receive age-appropriate questions.
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const displayName = m.nickname || `Age ${m.age_range}`;
                  return (
                    <div key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        vibrate(8);
                        setEditingMember(m);
                      }}
                      aria-label={`Edit ${displayName}`}
                      className="premium-card min-h-[44px] px-4 py-3 flex items-center gap-2 text-left no-tap-highlight hover:border-gold-500/30 transition-all duration-300 group"
                    >
                      <div className="w-8 h-8 rounded-lg bg-ink-700/50 flex items-center justify-center shrink-0">
                        <Users size={14} className="text-ivory-400" />
                      </div>
                      <div>
                        <p className="text-ivory-200 text-sm font-medium">
                          {displayName}
                        </p>
                        <p className="text-ivory-600 text-xs">
                          {m.age_range}{m.relationship ? ` · ${t(m.relationship)}` : ''}
                        </p>
                      </div>
                      <ChevronRight size={14} className="text-ivory-600 group-hover:text-gold-300 transition-colors ml-1" />
                    </button>
                    {m.nickname && <CommunityReportAction surface="family" kind="family_members" itemId={m.id}/>}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Sermon Discussions */}
          <section className="mt-6 animate-fade-in-up" style={{ animationDelay: '0.08s' }}>
            <button
              onClick={() => {
                vibrate(8);
                onOpenSermonDiscussions();
              }}
              className="premium-card p-5 w-full text-left no-tap-highlight hover:border-gold-500/30 transition-all duration-300 group"
            >
              <div className="flex items-center gap-3 mb-2">
                <BookOpen size={16} className="text-gold-400" />
                <p className="text-ivory-100 font-medium text-sm">Sermon Discussions</p>
                <ChevronRight size={16} className="text-ivory-600 group-hover:text-gold-300 transition-colors ml-auto" />
              </div>
              <p className="text-ivory-500 text-xs leading-relaxed">Bring a sermon point back to Scripture and talk through it together.</p>
            </button>
          </section>

          {/* Feature Grid */}
          <section className="mt-6 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
            <div className="grid grid-cols-2 gap-3">
              <FeatureCard
                icon={MessageCircle}
                label="My Child Asked..."
                desc="Parent-first guidance"
                onClick={() => {
                  vibrate(8);
                  setSubView('child_asked');
                }}
              />
              <FeatureCard
                icon={Scroll}
                label="Catechism"
                desc="Westminster · Heidelberg"
                onClick={() => {
                  vibrate(8);
                  setSubView('catechism');
                }}
              />
              <FeatureCard
                icon={Landmark}
                label="Family Journey"
                desc="Foundations pathway"
                onClick={() => {
                  vibrate(8);
                  setSubView('journey');
                }}
              />
              <FeatureCard
                icon={BookOpen}
                label="Parent Guide"
                desc="Biblical parenting"
                onClick={() => {
                  vibrate(8);
                  setSubView('parent_guide');
                }}
              />
              <FeatureCard
                icon={Heart}
                label="Family Prayer"
                desc="Pray together"
                onClick={() => {
                  vibrate(8);
                  setSubView('family_prayer');
                }}
              />
              <FeatureCard
                icon={Info}
                label="Unbelieving Family"
                desc="Prayer & guidance"
                onClick={() => {
                  vibrate(8);
                  setSubView('family_prayer');
                }}
              />
            </div>
          </section>

          {/* Privacy note */}
          <section className="mt-6 animate-fade-in-up" style={{ animationDelay: '0.15s' }}>
            <div className="flex items-start gap-2 px-1">
              <Shield size={13} className="text-sage-400/60 shrink-0 mt-0.5" />
              <p className="text-ivory-600 text-xs leading-relaxed">
Family Prayer, Journey, Catechism, Walks, and Sermon Discussions are shared with the adults you invite. Personal data stays private to each person. SOLAPATH does not create advertising profiles for children, infer sensitive characteristics, or enable social discovery.
              </p>
            </div>
          </section>

          {/* AI rule */}
          <section className="mt-4 animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
            <div className="flex items-start gap-2 px-1">
              <Sparkles size={13} className="text-gold-400/60 shrink-0 mt-0.5" />
              <p className="text-ivory-600 text-xs leading-relaxed">
                SOLAPATH Family equips the parent. It does not replace the parent. AI guides you to guide your children.
              </p>
            </div>
          </section>
        </div>
      )}
    </PullToRefresh>
    </div>
  );
}

function FeatureCard({
  icon: Icon,
  label,
  desc,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  desc: string;
  onClick: () => void;
}) {
  const { t } = useLanguage();
  return (
    <button
      onClick={onClick}
      className="premium-card p-4 text-left no-tap-highlight hover:border-gold-500/30 transition-all duration-300 group"
    >
      <div className="w-10 h-10 rounded-xl bg-ink-700/50 flex items-center justify-center mb-3">
        <Icon size={17} className="text-ivory-400 group-hover:text-gold-300 transition-colors" />
      </div>
      <p className="text-ivory-100 font-medium text-sm">{t(label)}</p>
      <p className="text-ivory-600 text-xs mt-0.5">{t(desc)}</p>
    </button>
  );
}
