import { useState, useEffect, useRef, useCallback } from 'react'

export function useGoldPrices(active = true) {
    const [goldPrices, setGoldPrices] = useState(null)
    const [goldFetchError, setGoldFetchError] = useState(false)
    const [lastUpdateTime, setLastUpdateTime] = useState(null)

    const pending = useRef(false)
    const lastSuccess = useRef(0)
    const fetchGoldPrices = useCallback(async () => {
        if (pending.current) return
        pending.current = true
        setGoldFetchError(false)
        try {
            // Using Netlify Redirect Proxy (/api/truncgil/today.json -> finans.truncgil.com/today.json)
            const [resGold, resEth] = await Promise.all([
                fetch(`/api/truncgil/today.json?_=${new Date().getTime()}`).catch(() => null),
                fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=try').catch(() => null)
            ])

            if (resGold && resGold.ok) {
                const data = await resGold.json();

                // Merge Ethereum
                if (resEth && resEth.ok) {
                    try {
                        const ethData = await resEth.json()
                        const ethPrice = ethData?.ethereum?.try;
                        if (ethPrice) {
                            const ethFormatted = ethPrice.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                            data['ethereum'] = {
                                "Alış": ethFormatted,
                                "Satış": ethFormatted,
                                "Tür": "Kripto"
                            }
                        }
                    } catch (e) { console.warn(e) }
                }

                lastSuccess.current = Date.now()
                setGoldPrices(data)
                setLastUpdateTime(new Date()) // User requested local system time
                return
            }
            throw new Error('API Error')
        } catch (e) {
            console.warn("Live price fetch failed.", e)
            setGoldFetchError(true)
            setGoldPrices(null)
        } finally {
            pending.current = false
        }
    }, [])

    // Warm prices once, then refresh only while the portfolio is visible.
    useEffect(() => {
        if (document.visibilityState === 'visible') fetchGoldPrices()
    }, [fetchGoldPrices])

    useEffect(() => {
        if (!active) return
        const refresh = () => {
            if (document.visibilityState === 'visible') fetchGoldPrices()
        }
        if (Date.now() - lastSuccess.current >= 60000) refresh()
        const interval = setInterval(refresh, 60000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            clearInterval(interval)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [active, fetchGoldPrices])

    return { goldPrices, goldFetchError, fetchGoldPrices, lastUpdateTime }
}
