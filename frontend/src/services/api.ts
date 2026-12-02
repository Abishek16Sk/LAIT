import type { AnswerResult, LearnerProgress, Question } from '../types/lait'

const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof payload?.detail === 'string' ? payload.detail : `Request failed (${response.status})`
    throw new Error(detail)
  }
  return payload as T
}

export async function fetchSubjects() {
  const data = await request<{ subjects: string[] }>('/api/questions/subjects')
  return data.subjects
}

export async function fetchQuestions(subject?: string) {
  const query = subject ? `?subject=${encodeURIComponent(subject)}&limit=500` : '?limit=500'
  const data = await request<{ questions: Question[] }>(`/api/questions${query}`)
  return data.questions
}

export function submitAnswer(questionId: number, answer: Record<string, unknown>, elapsedSeconds?: number) {
  return request<AnswerResult>(`/api/questions/id/${questionId}/answer`, {
    method: 'POST',
    body: JSON.stringify({ learner_id: learnerId(), elapsed_seconds: elapsedSeconds, ...answer }),
  })
}

export function fetchProgress() {
  return request<LearnerProgress>(`/api/learners/${encodeURIComponent(learnerId())}/progress`)
}

export function askTutor(message: string, subject?: string, learnerContext?: string) {
  return request<{ response: string; provider: string; sources: Array<{ label: string; url: string | null }> }>('/api/tutor/chat', {
    method: 'POST',
    body: JSON.stringify({ message, subject, learner_context: learnerContext }),
  })
}

export function requestReasoningFeedback(questionId: number, reasoning: string) {
  return request<{ feedback: string; provider: string; is_correct: boolean; score: number }>('/api/tutor/answer-feedback', {
    method: 'POST',
    body: JSON.stringify({ question_id: questionId, learner_id: learnerId(), reasoning }),
  })
}

export function requestQuestionExplanation(questionId: number) {
  return request<{ explanation: string; provider: string }>('/api/tutor/question-explanation', {
    method: 'POST',
    body: JSON.stringify({ question_id: questionId, learner_id: learnerId() }),
  })
}

export function learnerId() {
  const key = 'lait-learner-id'
  let id = localStorage.getItem(key)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(key, id)
  }
  return id
}
