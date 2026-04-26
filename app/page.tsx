'use client'

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
const BABY_ID = 'dfc12b1e-9b9c-42e7-b813-20315c20d917'

type FeedRecord = {
  id: string
  start_time: string
  end_time: string | null
  volume_ml: number
  choking_count: number
  spit_up: boolean
  memo: string
  created_by: string
}

export default function Page() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)

  const [activeRecord, setActiveRecord] = useState<FeedRecord | null>(null)
  const [records, setRecords] = useState<FeedRecord[]>([])

  const [volume, setVolume] = useState(80)
  const [spitUp, setSpitUp] = useState(false)
  const [memo, setMemo] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    checkUser()
  }, [])

  const checkUser = async () => {
    const { data } = await supabase.auth.getUser()
    const user = data.user

    setUserEmail(user?.email ?? null)
    setUserId(user?.id ?? null)

    if (user) {
      const loadedRecords = await loadRecords(user.id)
      await loadActiveRecord(user.id)

      if (loadedRecords.length > 0) {
        const lastCompleted = loadedRecords.find((r) => r.end_time)
        if (lastCompleted && lastCompleted.volume_ml > 0) {
          setVolume(lastCompleted.volume_ml)
        } else {
          setVolume(getTimeBasedRecommendedVolume())
        }
      } else {
        setVolume(getTimeBasedRecommendedVolume())
      }
    }
  }

  const signup = async () => {
    const { error } = await supabase.auth.signUp({ email, password })

    if (error) alert(error.message)
    else alert('회원가입 완료. 이메일 인증 후 로그인하세요.')
  }

  const login = async () => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) alert(error.message)
    else {
      alert('로그인 성공')
      await checkUser()
    }
  }

  const logout = async () => {
    await supabase.auth.signOut()
    setUserEmail(null)
    setUserId(null)
    setActiveRecord(null)
    setRecords([])
  }

  const loadRecords = async (uid: string) => {
    const { data, error } = await supabase
      .from('feed_records')
      .select('*')
      .eq('baby_id', BABY_ID)
      .order('start_time', { ascending: false })

    if (!error && data) {
      setRecords(data)
      return data as FeedRecord[]
    }

    return []
  }

  const loadActiveRecord = async (uid: string) => {
    const { data } = await supabase
      .from('feed_records')
      .select('*')
      .eq('created_by', uid)
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .limit(1)
      .maybeSingle()

    setActiveRecord(data)
  }

  const getTimeBasedRecommendedVolume = () => {
    const hour = new Date().getHours()

    if (hour >= 22 || hour < 6) {
      return 80
    }

    if (hour >= 6 && hour < 12) {
      return 120
    }

    if (hour >= 12 && hour < 18) {
      return 160
    }

    return 120
  }

  const getRecommendedVolumeText = () => {
    const lastCompleted = records.find((r) => r.end_time && r.volume_ml > 0)

    if (lastCompleted) {
      return `이전 수유량 기준 추천: ${lastCompleted.volume_ml}ml`
    }

    return `현재 시간대 기준 추천: ${getTimeBasedRecommendedVolume()}ml`
  }

  const getLastCompletedRecord = () => {
    return records.find((r) => r.end_time)
  }

  const getFeedIntervalText = () => {
    if (!activeRecord) return '현재 진행 중인 수유가 없습니다.'

    const lastCompleted = records.find(
      (r) => r.end_time && r.id !== activeRecord.id
    )

    if (!lastCompleted || !lastCompleted.end_time) {
      return '이전 완료 수유 기록이 없습니다.'
    }

    const start = new Date(activeRecord.start_time).getTime()
    const lastEnd = new Date(lastCompleted.end_time).getTime()
    const diffMs = start - lastEnd

    if (diffMs < 0) return '간격 계산 불가'

    const totalMinutes = Math.floor(diffMs / 1000 / 60)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60

    return `지난 수유 종료 후 ${hours}시간 ${minutes}분 뒤 시작`
  }

  const getDurationText = (record: FeedRecord) => {
    if (!record.end_time) return '진행 중'

    const start = new Date(record.start_time).getTime()
    const end = new Date(record.end_time).getTime()
    const diff = Math.floor((end - start) / 1000)

    const minutes = Math.floor(diff / 60)
    const seconds = diff % 60

    return `${minutes}분 ${seconds}초`
  }

  const getTodayTotalVolume = () => {
    const today = new Date().toDateString()

    return records
      .filter((record) => {
        const recordDate = new Date(record.start_time).toDateString()
        return recordDate === today && record.end_time
      })
      .reduce((sum, record) => sum + (record.volume_ml || 0), 0)
  }

  const getTodayFeedCount = () => {
    const today = new Date().toDateString()

    return records.filter((record) => {
      const recordDate = new Date(record.start_time).toDateString()
      return recordDate === today && record.end_time
    }).length
  }

  const startFeeding = async () => {
    if (!userId) return alert('로그인이 필요합니다.')

    const now = new Date().toISOString()
    const recommendedVolume = getLastCompletedRecord()?.volume_ml || getTimeBasedRecommendedVolume()

    setVolume(recommendedVolume)

    const { data, error } = await supabase
      .from('feed_records')
      .insert({
        baby_id: BABY_ID,
        start_time: now,
        created_by: userId,
        volume_ml: 0,
        choking_count: 0,
        spit_up: false,
        memo: '',
      })
      .select()
      .single()

    if (error) return alert(error.message)

    await supabase.from('feed_events').insert({
      record_id: data.id,
      baby_id: BABY_ID,
      event_type: 'start',
      event_time: now,
      created_by: userId,
    })

    setActiveRecord(data)
    setMessage('수유를 시작했습니다.')
    await loadRecords(userId)
  }

  const addChoking = async () => {
    if (!userId || !activeRecord) return

    const now = new Date().toISOString()
    const newCount = activeRecord.choking_count + 1

    const { error } = await supabase
      .from('feed_records')
      .update({ choking_count: newCount })
      .eq('id', activeRecord.id)

    if (error) return alert(error.message)

    await supabase.from('feed_events').insert({
      record_id: activeRecord.id,
      baby_id: BABY_ID,
      event_type: 'choking',
      event_time: now,
      created_by: userId,
    })

    setActiveRecord({ ...activeRecord, choking_count: newCount })
    setMessage('사레 발생을 기록했습니다.')
    await loadRecords(userId)
  }

  const finishFeeding = async () => {
    if (!userId || !activeRecord) return

    const now = new Date().toISOString()

    const { error } = await supabase
      .from('feed_records')
      .update({
        end_time: now,
        volume_ml: volume,
        spit_up: spitUp,
        memo,
      })
      .eq('id', activeRecord.id)

    if (error) return alert(error.message)

    await supabase.from('feed_events').insert({
      record_id: activeRecord.id,
      baby_id: BABY_ID,
      event_type: 'end',
      event_time: now,
      created_by: userId,
    })

    setActiveRecord(null)
    setSpitUp(false)
    setMemo('')
    setMessage('수유 종료 기록이 저장되었습니다.')
    await loadRecords(userId)
  }

  const adjustVolume = (amount: number) => {
    setVolume((prev) => Math.max(0, prev + amount))
  }

  const downloadCSV = () => {
    if (records.length === 0) {
      alert('다운로드할 기록이 없습니다.')
      return
    }

    const header = [
      '시작시각',
      '종료시각',
      '수유시간',
      '수유량(ml)',
      '사레횟수',
      '게우기',
      '메모',
    ]

    const rows = records.map((record) => [
      formatDate(record.start_time),
      record.end_time ? formatDate(record.end_time) : '진행 중',
      getDurationText(record),
      record.volume_ml,
      record.choking_count,
      record.spit_up ? '예' : '아니오',
      record.memo || '',
    ])

    const csvContent =
      '\uFEFF' +
      [header, ...rows]
        .map((row) =>
          row
            .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
            .join(',')
        )
        .join('\n')

    const blob = new Blob([csvContent], {
      type: 'text/csv;charset=utf-8;',
    })

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `feeding_records_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString('ko-KR')
  }

  if (userEmail) {
    return (
      <div style={{ padding: 20, maxWidth: 560 }}>
        <h2>수유 기록 앱</h2>
        <p>로그인됨: {userEmail}</p>

        <hr />

        <h3>오늘 요약</h3>
        <p>오늘 총 수유량: {getTodayTotalVolume()} ml</p>
        <p>오늘 수유 횟수: {getTodayFeedCount()}회</p>

        <button onClick={downloadCSV}>CSV 다운로드</button>

        <hr />

        <h3>현재 상태</h3>

        {activeRecord ? (
          <div>
            <p>수유 중</p>
            <p>시작: {formatDate(activeRecord.start_time)}</p>
            <p>{getFeedIntervalText()}</p>
            <p>사레 횟수: {activeRecord.choking_count}회</p>

            <button onClick={addChoking}>사레 +1</button>

            <br /><br />

            <label>수유량 ml</label>
            <p>{getRecommendedVolumeText()}</p>

            <div style={{ marginBottom: 10 }}>
              {[80, 100, 120, 160, 200, 240].map((v) => (
                <button
                  key={v}
                  onClick={() => setVolume(v)}
                  style={{
                    marginRight: 5,
                    marginBottom: 5,
                    padding: '6px 10px',
                    backgroundColor: volume === v ? '#0070f3' : '#eee',
                    color: volume === v ? 'white' : 'black',
                    border: 'none',
                    borderRadius: 6,
                    cursor: 'pointer',
                  }}
                >
                  {v}
                </button>
              ))}
            </div>

            <button onClick={() => adjustVolume(-20)}>-20</button>
            <span style={{ margin: '0 12px', fontWeight: 'bold' }}>
              {volume} ml
            </span>
            <button onClick={() => adjustVolume(20)}>+20</button>

            <br /><br />

            <input
              type="number"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />

            <br /><br />

            <label>
              <input
                type="checkbox"
                checked={spitUp}
                onChange={(e) => setSpitUp(e.target.checked)}
              />
              게우기 있었음
            </label>

            <br /><br />

            <textarea
              placeholder="메모"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={4}
              style={{ width: '100%' }}
            />

            <br /><br />

            <button onClick={finishFeeding}>수유 종료 및 저장</button>
          </div>
        ) : (
          <button onClick={startFeeding}>수유 시작</button>
        )}

        <p>{message}</p>

        <hr />

        <h3>최근 기록</h3>

        {records.length === 0 && <p>기록 없음</p>}

        {records.map((record) => (
          <div
            key={record.id}
            style={{
              border: '1px solid #ccc',
              padding: 10,
              marginBottom: 10,
            }}
          >
            <p>시작: {formatDate(record.start_time)}</p>
            <p>
              종료:{' '}
              {record.end_time ? formatDate(record.end_time) : '진행 중'}
            </p>
            <p>수유 시간: {getDurationText(record)}</p>
            <p>수유량: {record.volume_ml} ml</p>
            <p>사레: {record.choking_count}회</p>
            <p>게우기: {record.spit_up ? '예' : '아니오'}</p>
            <p>메모: {record.memo || '없음'}</p>
          </div>
        ))}

        <hr />

        <button onClick={logout}>로그아웃</button>
      </div>
    )
  }

  return (
    <div style={{ padding: 20 }}>
      <h2>로그인</h2>

      <input
        placeholder="이메일"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <br /><br />

      <input
        type="password"
        placeholder="비밀번호"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <br /><br />

      <button onClick={signup}>회원가입</button>
      <button onClick={login}>로그인</button>
    </div>
  )
}