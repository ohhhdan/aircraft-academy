import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import type { LessonCompleteResult } from '../context/AppContext';
import { LessonComplete } from '../components/LessonComplete';
import { XpPop } from '../components/XpPop';
import {
  QuizFeedback,
  OptionContent,
  getOptionMarkState,
  optionBtnClass,
} from '../components/QuizFeedback';
import { useMedia } from '../context/MediaContext';
import { aircraft, getAircraftById, pickRandom, shuffle } from '../utils/data';
import { getNodeById, XP_PER_CORRECT } from '../content/lessonPath';
import { spotterLearnMore, spotterTell } from '../utils/learnMore';
import { variantGroups, type Variant } from '../utils/variants';
import type { Aircraft, CategoryGroup } from '../types';

type Mode = 'easy' | 'hard';
type Phase = 'setup' | 'exercise' | 'result';

interface AnswerFeedback {
  ok: boolean;
  explanation: string;
  learnMore?: React.ReactNode;
  xp?: number;
  /** Wrong answer with tries left  -  retry only, don't advance */
  canRetry?: boolean;
  /** Wrong answer out of tries  -  show Next */
  canAdvance?: boolean;
}

const MAX_ATTEMPTS = 3;

function tellLine(mode: Mode, tell: string) {
  return mode === 'hard' ? tell : `Spot it by the ${tell}.`;
}

export function SpotterPage() {
  const [params] = useSearchParams();
  const nodeId = params.get('node');
  const node = nodeId ? getNodeById(nodeId) : undefined;
  const groupParam = (params.get('group') as CategoryGroup | null) ?? node?.categoryGroup;
  const modeParam = params.get('mode') as Mode | null;

  const practiceMistakes = params.get('practice') === 'mistakes';

  const {
    startExercise,
    endExercise,
    loseLife,
    markAircraftMastered,
    awardLessonComplete,
    recordMistake,
    clearMistake,
    canStartExercise,
    preferences,
    state,
  } = useApp();
  const { getSpotPhoto } = useMedia();
  const [mode, setMode] = useState<Mode>(modeParam ?? preferences.spotterMode);
  const [phase, setPhase] = useState<Phase>('setup');
  const [current, setCurrent] = useState<Aircraft | null>(null);
  const [options, setOptions] = useState<Aircraft[]>([]);
  const [variantOptions, setVariantOptions] = useState<string[]>([]);
  const [variant, setVariant] = useState<Variant | null>(null);
  const [answered, setAnswered] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [lostLifeThisQuestion, setLostLifeThisQuestion] = useState(false);
  /** First-try corrects (Duolingo-style accuracy) */
  const [firstTryScore, setFirstTryScore] = useState(0);
  const [round, setRound] = useState(0);
  const [lessonResult, setLessonResult] = useState<LessonCompleteResult | null>(null);
  const [xpPop, setXpPop] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [revealCorrect, setRevealCorrect] = useState(false);
  const familyGroup = variantGroups.find((g) => g.id === params.get('family'));
  const totalRounds = familyGroup
    ? Math.min(10, familyGroup.variants.length * 2)
    : practiceMistakes
      ? Math.min(10, Math.max(4, state.mistakeAircraftIds.length || 8))
      : node?.sessionSize ?? 10;

  const pool = useMemo(() => {
    if (practiceMistakes && state.mistakeAircraftIds.length > 0) {
      const weak = state.mistakeAircraftIds
        .map((id) => getAircraftById(id))
        .filter((a): a is Aircraft => Boolean(a));
      if (weak.length >= 1) {
        // Pad with same-category peers so we always have distractors
        const cat = weak[0].categoryGroup;
        const peers = aircraft.filter((a) => a.categoryGroup === cat && !weak.some((w) => w.id === a.id));
        return [...weak, ...peers].slice(0, Math.max(4, weak.length + 3));
      }
    }
    if (!groupParam) return aircraft;
    const filtered = aircraft.filter((a) => a.categoryGroup === groupParam);
    return filtered.length >= 4 ? filtered : aircraft;
  }, [groupParam, practiceMistakes, state.mistakeAircraftIds]);

  const correctAnswer = current
    ? mode === 'easy'
      ? current.family
      : variant?.name ?? ''
    : '';

  const photo = useMemo(() => {
    if (!current) return null;
    if (mode === 'hard') return variant ? { url: variant.image, attribution: '' } : null;
    return getSpotPhoto(current);
  }, [current, mode, variant, getSpotPhoto]);

  const [photoState, setPhotoState] = useState<{ url: string; ok: boolean } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const photoReady = Boolean(photo?.url) && photoState?.url === photo?.url && photoState?.ok === true;
  const photoFailed =
    Boolean(photo) && (!photo?.url || (photoState?.url === photo.url && photoState?.ok === false));

  // Start every question (and the setup and result screens) at the top
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [phase, round, current]);

  // Bring the answer feedback into view if it lands below the fold
  useEffect(() => {
    if (feedback) feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [feedback]);

  const resetQuestion = useCallback(() => {
    setAnswered(false);
    setChosen(null);
    setFeedback(null);
  }, []);

  const optionMark = (optionKey: string) => {
    if (eliminated.includes(optionKey)) return 'incorrect' as const;
    if (answered && chosen === optionKey && feedback && !feedback.ok) return 'incorrect' as const;
    return getOptionMarkState(
      optionKey,
      chosen,
      correctAnswer,
      answered,
      revealCorrect || Boolean(feedback?.ok)
    );
  };

  const startRound = useCallback(() => {
    if (mode === 'hard') {
      // One family per question, so every wrong answer is a close relative
      const inCategory = variantGroups.filter((g) =>
        g.aircraftIds.some((id) => getAircraftById(id)?.categoryGroup === groupParam)
      );
      const groups = familyGroup ? [familyGroup] : inCategory.length ? inCategory : variantGroups;
      const group = shuffle(groups)[0];
      const next = shuffle(group.variants.filter((v) => v.name !== variant?.name))[0];
      const others = pickRandom(
        group.variants.filter((v) => v.name !== next.name),
        3
      );
      setVariant(next);
      setCurrent(getAircraftById(group.aircraftIds[0]) ?? null);
      setVariantOptions(shuffle([next, ...others]).map((v) => v.name));
      setLostLifeThisQuestion(false);
      setAttempts(0);
      setEliminated([]);
      setRevealCorrect(false);
      resetQuestion();
      setPhase('exercise');
      startExercise('spotter');
      return;
    }
    // Prefer unresolved mistakes first when practicing weak spots
    let target: Aircraft;
    if (practiceMistakes && state.mistakeAircraftIds.length > 0) {
      const weakPool = state.mistakeAircraftIds
        .map((id) => getAircraftById(id))
        .filter((a): a is Aircraft => Boolean(a) && pool.some((p) => p.id === a.id));
      target = weakPool.length
        ? weakPool[Math.floor(Math.random() * weakPool.length)]
        : shuffle(pool)[0];
    } else {
      target = shuffle(pool)[0];
    }
    const distractors = pickRandom(
      pool.filter((a) => a.categoryGroup === target.categoryGroup && a.id !== target.id),
      3
    );
    if (distractors.length < 3) {
      const extra = pickRandom(
        pool.filter((a) => a.id !== target.id && !distractors.some((d) => d.id === a.id)),
        3 - distractors.length
      );
      distractors.push(...extra);
    }
    setCurrent(target);
    setOptions(shuffle([target, ...distractors.slice(0, 3)]));
    setLostLifeThisQuestion(false);
    setAttempts(0);
    setEliminated([]);
    setRevealCorrect(false);
    resetQuestion();
    setPhase('exercise');
    startExercise('spotter');
  }, [mode, startExercise, resetQuestion, pool, practiceMistakes, state.mistakeAircraftIds, familyGroup, groupParam, variant]);

  const handleAnswer = (answer: string) => {
    if (answered || !current || eliminated.includes(answer)) return;
    const ok = answer === correctAnswer;
    setChosen(answer);
    setAnswered(true);

    if (ok) {
      const firstTry = attempts === 0 && !lostLifeThisQuestion;
      markAircraftMastered(current.id);
      setRevealCorrect(true);
      if (firstTry) {
        setFirstTryScore((s) => s + 1);
        setXpPop((n) => n + 1);
        clearMistake(current.id);
      }
      const tell = mode === 'hard' && variant ? variant.tell : spotterTell(current);
      const nick = mode === 'easy' && current.nickname ? `"${current.nickname}". ` : '';
      setFeedback({
        ok: true,
        xp: firstTry ? XP_PER_CORRECT : undefined,
        explanation: `This is the ${correctAnswer}. ${nick}Logged. ${tellLine(mode, tell)}`,
      });
      return;
    }

    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setEliminated((prev) => (prev.includes(answer) ? prev : [...prev, answer]));
    if (!lostLifeThisQuestion) {
      loseLife();
      setLostLifeThisQuestion(true);
      recordMistake(current.id);
    }

    const tell = mode === 'hard' && variant ? variant.tell : spotterTell(current);
    if (nextAttempts >= MAX_ATTEMPTS) {
      setRevealCorrect(true);
      setFeedback({
        ok: false,
        canAdvance: true,
        explanation: `The answer is ${correctAnswer}. You chose ${answer}. ${tellLine(mode, tell)}`,
        learnMore: mode === 'easy' ? spotterLearnMore(current, preferences.showLearnLinks) : undefined,
      });
    } else if (nextAttempts === 1) {
      setFeedback({
        ok: false,
        canRetry: true,
        explanation: '',
      });
    } else {
      setFeedback({
        ok: false,
        canRetry: true,
        explanation: mode === 'hard' ? `Hint: ${tell}` : `Hint: look for ${tell}.`,
      });
    }
  };

  const showAnswer = () => {
    if (!current || revealCorrect) return;
    if (!lostLifeThisQuestion) {
      loseLife();
      setLostLifeThisQuestion(true);
      recordMistake(current.id);
    }
    setRevealCorrect(true);
    setAnswered(true);
    setAttempts(MAX_ATTEMPTS);
    const tell = mode === 'hard' && variant ? variant.tell : spotterTell(current);
    setFeedback({
      ok: false,
      canAdvance: true,
      explanation: `The answer is ${correctAnswer}. ${tellLine(mode, tell)} (0 XP)`,
      learnMore: mode === 'easy' ? spotterLearnMore(current, preferences.showLearnLinks) : undefined,
    });
  };

  const finishLesson = (finalFirstTry: number) => {
    const result = awardLessonComplete({
      nodeId,
      moduleId: 'spotter',
      correct: finalFirstTry,
      total: totalRounds,
    });
    setLessonResult(result);
    setPhase('result');
    endExercise();
  };

  const nextRound = () => {
    const newRound = round + 1;
    const finalFirstTry = firstTryScore;
    setRound(newRound);
    if (newRound >= totalRounds) {
      finishLesson(finalFirstTry);
      return;
    }
    startRound();
  };

  if (phase === 'setup') {
    return (
      <div>
        <div className="eyebrow">
          {practiceMistakes ? 'Practice · Weak Spots' : node ? node.title : 'Photo ID'}
        </div>
        <h2 className="serif" style={{ margin: '0 0 8px' }}>
          {practiceMistakes ? 'Clear your mistakes' : node ? 'Ready?' : 'Read the ramp'}
        </h2>
        <p className="text-faint" style={{ maxWidth: 520, textWrap: 'pretty' }}>
          {practiceMistakes
            ? `Review the ${state.mistakeAircraftIds.length} aircraft you missed recently. First-try correct clears them from the queue.`
            : node
              ? node.subtitle
              : 'Look at each photo and tap the matching aircraft. Wrong answers cost a heart. You can try again.'}
        </p>

        <div className="wire-copy" style={{ marginTop: 18, maxWidth: 520 }}>
          <div className="timestamp">How it works</div>
          Study the photo, then choose the aircraft name from the four options.
          {mode === 'hard'
            ? ` Pick the exact variant${familyGroup ? ` of the ${familyGroup.title}` : ''} (for example 737-800 vs MAX 8).`
            : ' Name the type (for example Boeing 737 or Airbus A320).'}
          {' '}
          You get up to three tries. The correct answer is only shown after the third miss, or when you tap Show answer (0 XP).
          {' '}
          You&apos;ll see {totalRounds} photos this round.
        </div>

        {!modeParam && (
          <div className="option-grid" style={{ maxWidth: 440, marginTop: 20 }}>
            <button
              type="button"
              className={`option-btn ${mode === 'easy' ? 'correct' : ''}`}
              onClick={() => setMode('easy')}
            >
              <strong>Type ID</strong>
              <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>e.g. Boeing 737</div>
            </button>
            <button
              type="button"
              className={`option-btn ${mode === 'hard' ? 'correct' : ''}`}
              onClick={() => setMode('hard')}
            >
              <strong>Variant ID</strong>
              <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>e.g. 737-800 vs MAX</div>
            </button>
          </div>
        )}
        <button
          type="button"
          className="btn btn-primary pressable"
          style={{ marginTop: 24 }}
          onClick={() => {
            setRound(0);
            setFirstTryScore(0);
            setLessonResult(null);
            startRound();
          }}
          disabled={!canStartExercise}
        >
          Start · {totalRounds} questions · +{node?.xpReward ?? 20} XP
        </button>
      </div>
    );
  }

  if (phase === 'result' && lessonResult) {
    return (
      <LessonComplete
        result={lessonResult}
        score={firstTryScore}
        total={totalRounds}
        title={lessonResult.perfect ? 'Perfect flight!' : 'Lesson complete!'}
        onAgain={() => {
          setPhase('setup');
          setLessonResult(null);
        }}
      />
    );
  }

  if (!current || !photo) return null;

  return (
    <div>
      <XpPop trigger={xpPop} amount={XP_PER_CORRECT} />
      <div className="quiz-progress" style={{ marginBottom: 12 }}>
        <div className="quiz-progress-fill" style={{ width: `${((round + 1) / totalRounds) * 100}%` }} />
      </div>
      <div className="mono text-muted" style={{ fontSize: 11, marginBottom: 16 }}>
        {round + 1} / {totalRounds}
      </div>

      <div className="quiz-layout">
      <div className="photo-frame photo-frame--quiz">
        {photoFailed ? (
          <div className="photo-fallback" role="alert">
            <p>This picture didn&apos;t load. Skipping it won&apos;t cost a heart.</p>
            {!answered && attempts === 0 && (
              <button type="button" className="btn btn-secondary pressable" onClick={startRound}>
                Skip this picture
              </button>
            )}
          </div>
        ) : (
          <img
            key={photo.url}
            src={photo.url}
            alt="Aircraft for identification"
            onLoad={() => setPhotoState({ url: photo.url, ok: true })}
            onError={() => setPhotoState({ url: photo.url, ok: false })}
          />
        )}
      </div>

      <div className="quiz-side">
      <div className="option-grid option-grid--quiz">
        {mode === 'easy'
          ? options.map((ac) => {
              const mark = optionMark(ac.family);
              return (
                <button
                  key={ac.id}
                  type="button"
                  className={optionBtnClass(mark)}
                  onClick={() => handleAnswer(ac.family)}
                  disabled={!photoReady || answered || eliminated.includes(ac.family)}
                >
                  <OptionContent label={ac.family} state={mark} />
                </button>
              );
            })
          : variantOptions.map((v) => {
              const mark = optionMark(v);
              return (
                <button
                  key={v}
                  type="button"
                  className={optionBtnClass(mark)}
                  onClick={() => handleAnswer(v)}
                  disabled={!photoReady || answered || eliminated.includes(v)}
                >
                  <OptionContent label={v} state={mark} />
                </button>
              );
            })}
      </div>

      {feedback && (
        <div ref={feedbackRef} className="quiz-feedback-anchor">
        <QuizFeedback
          correct={feedback.ok}
          explanation={feedback.explanation}
          learnMore={feedback.learnMore}
          xpGained={feedback.xp}
          onNext={feedback.ok || feedback.canAdvance ? nextRound : undefined}
          onRetry={feedback.canRetry ? resetQuestion : undefined}
          onShowAnswer={feedback.canRetry && !revealCorrect ? showAnswer : undefined}
          nextLabel={round + 1 >= totalRounds ? 'Claim XP →' : 'Next →'}
        />
        </div>
      )}
      {!feedback && !revealCorrect && !photoFailed && (
        <div style={{ marginTop: 16 }}>
          <button type="button" className="btn btn-secondary pressable" onClick={showAnswer}>
            Show answer (0 XP)
          </button>
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
