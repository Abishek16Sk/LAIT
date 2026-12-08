export type QuestionType = 'MCQ' | 'MSQ' | 'NAT'

export type QuestionDifficulty = 'easy' | 'medium' | 'hard'

export type Question = {
  id: number
  source_id: number
  question_number: number
  subject: string
  topic: string | null
  year: number | null
  difficulty: string | null
  effective_difficulty?: QuestionDifficulty
  question_type: QuestionType
  marks: number
  question_text: string
  options: Array<string | { text?: string; label?: string }> | null
  source_url: string | null
}

export type AdaptiveQuestionSet = {
  recommended_difficulty: QuestionDifficulty
  selected_difficulty: QuestionDifficulty
  recent_accuracy: number | null
  weak_topics: string[]
  adaptation_reason: string
  questions: Question[]
}

export type TutorChatResponse = {
  response: string
  provider: string
  teaching_mode: string
  teaching_reason?: string
  sources: Array<{ label: string; url: string | null }>
  conversation: ConversationSummary
}

export type AnswerResult = {
  attempt_id: number
  question_id: number
  question_number: number
  subject: string
  question_type: QuestionType
  is_correct: boolean
  score: number
  marks: number
  negative_marks: number
  correct_answer: { index?: number; indices?: number[]; min?: number; max?: number }
  explanation: string | null
}

export type SubjectProgress = {
  subject: string
  attempts: number
  correct: number
  accuracy: number | null
  score: number
  bkt_mastery?: number | null
}

export type LearnerProgress = {
  learner_id: string
  attempts: number
  correct: number
  accuracy: number
  score: number
  study_seconds: number
  subjects: SubjectProgress[]
  recommendation: {
    subject: string | null
    question: { id: number; question_number: number; subject: string } | null
    reason: string
  }
  learner_model: {
    knowledge_model: { name: string; parameters: Record<string, number | string> }
    topics: Array<{
      subject: string
      topic: string
      attempts: number
      accuracy: number
      mastery_probability: number
      mastery_estimate: number
      predicted_correct_probability: number
      evidence_level: string
      repeated_error: boolean
    }>
    irt: {
      status: 'collecting' | 'calibrated'
      learner_status: 'collecting' | 'ready'
      theta: number | null
      ability_band: string | null
      responses: number
      eligible_responses: number
      learners: number
      items: number
      minimums: Record<string, number>
    }
  }
  recent_attempts: Array<{
    question_id: number
    question_number: number
    subject: string
    is_correct: boolean
    score: number
    created_at: string
  }>
}

export type LearnerProfile = {
  user_id: string
  email: string | null
  display_name: string
  strongest_subject: string
  focus_subject: string
  weekly_study_hours: number
  preferred_learning_style: 'balanced' | 'concepts' | 'practice'
  target_exam_date: string | null
  selected_plan_scenario: 'light' | 'balanced' | 'intensive'
  selected_plan_hours: number
}

export type StudyPlanScenario = {
  id: 'light' | 'balanced' | 'intensive'
  title: string
  weekly_hours: number
  sessions: Array<{
    day: string
    subject: string
    duration_minutes: number
    activity: string
    why: string
  }>
  subject_minutes: Record<string, number>
}

export type LearningPlan = {
  profile: LearnerProfile
  subjects: SubjectProgress[]
  scenarios: StudyPlanScenario[]
  selected_scenario: string
  generated_at: string
}

export type ConversationSummary = {
  id: number
  user_id: string
  title: string
  created_at: string
  updated_at: string
}

export type SavedChatMessage = {
  id: number
  role: 'user' | 'assistant'
  content: string
  sources: Array<{ label: string; url: string | null }>
  created_at: string
}
