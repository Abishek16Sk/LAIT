export type QuestionType = 'MCQ' | 'MSQ' | 'NAT'

export type Question = {
  id: number
  source_id: number
  question_number: number
  subject: string
  topic: string | null
  year: number | null
  difficulty: string | null
  question_type: QuestionType
  marks: number
  question_text: string
  options: Array<string | { text?: string; label?: string }> | null
  source_url: string | null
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
  accuracy: number
  score: number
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
  recent_attempts: Array<{
    question_id: number
    question_number: number
    subject: string
    is_correct: boolean
    score: number
    created_at: string
  }>
}
