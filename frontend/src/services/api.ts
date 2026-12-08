import type { AdaptiveQuestionSet, AnswerResult, LearnerProgress, Question, TutorChatResponse } from '../types/lait'
import type { ConversationSummary, LearnerProfile, LearningPlan, SavedChatMessage, StudyPlanScenario } from '../types/lait'
import { currentAccessToken, currentUserId } from './auth'

const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await currentAccessToken()
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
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

export async function fetchAdaptiveQuestions(options: {
  subject?: string
  difficulty?: 'auto' | 'easy' | 'medium' | 'hard'
  count?: number
  focusWeak?: boolean
}) {
  const params = new URLSearchParams()
  if (options.subject && options.subject !== 'All subjects') params.set('subject', options.subject)
  if (options.difficulty) params.set('difficulty', options.difficulty)
  if (options.count) params.set('count', String(options.count))
  if (options.focusWeak) params.set('focus_weak', 'true')
  return request<AdaptiveQuestionSet>(`/api/questions/adaptive?${params.toString()}`)
}

export function submitAnswer(questionId: number, answer: Record<string, unknown>, elapsedSeconds?: number) {
  return currentUserId().then(learner_id => request<AnswerResult>(`/api/questions/id/${questionId}/answer`, {
    method: 'POST',
    body: JSON.stringify({ learner_id, elapsed_seconds: elapsedSeconds, ...answer }),
  }))
}

export async function fetchProgress() {
  const id = await currentUserId()
  return request<LearnerProgress>(`/api/learners/${encodeURIComponent(id)}/progress`)
}

export function fetchConversations() {
  return request<{ conversations: ConversationSummary[] }>('/api/conversations')
}

export function createConversation(firstMessage: string) {
  return request<{ conversation: ConversationSummary; user_message_id: number }>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ first_message: firstMessage }),
  })
}

export function fetchConversationMessages(conversationId: number) {
  return request<{ conversation: ConversationSummary; messages: SavedChatMessage[] }>(`/api/conversations/${conversationId}/messages`)
}

export function askTutor(
  message: string,
  subject?: string,
  learnerContext?: string,
  conversationId?: number,
  userMessageId?: number,
  visualizationContext?: string,
) {
  return request<TutorChatResponse>('/api/tutor/chat', {
    method: 'POST',
    body: JSON.stringify({
      message,
      subject,
      learner_context: learnerContext,
      visualization_context: visualizationContext,
      conversation_id: conversationId,
      user_message_id: userMessageId,
    }),
  })
}

export function requestReasoningFeedback(questionId: number, reasoning: string) {
  return currentUserId().then(learner_id => request<{ feedback: string; provider: string; is_correct: boolean; score: number }>('/api/tutor/answer-feedback', {
    method: 'POST',
    body: JSON.stringify({ question_id: questionId, learner_id, reasoning }),
  }))
}

export function requestQuestionExplanation(questionId: number) {
  return currentUserId().then(learner_id => request<{ explanation: string; provider: string }>('/api/tutor/question-explanation', {
    method: 'POST',
    body: JSON.stringify({ question_id: questionId, learner_id }),
  }))
}

export function fetchLearnerProfile() {
  return request<{ profile: LearnerProfile | null }>('/api/personalization/profile')
}

export function saveLearnerProfile(profile: Omit<LearnerProfile, 'user_id' | 'email' | 'selected_plan_scenario' | 'selected_plan_hours'>) {
  return request<{ profile: LearnerProfile }>('/api/personalization/profile', {
    method: 'PUT',
    body: JSON.stringify(profile),
  })
}

export function fetchLearningPlan() {
  return request<LearningPlan>('/api/personalization/plan')
}

export function selectLearningPlan(scenario: StudyPlanScenario['id']) {
  return request<{ profile: LearnerProfile; selected_plan: StudyPlanScenario }>('/api/personalization/plan/select', {
    method: 'POST',
    body: JSON.stringify({ scenario }),
  })
}
