package net.clevertree.clevos

import android.content.Context
import chat.clevertree.geo.Place
import chat.clevertree.geo.WeatherPrefs
import chat.clevertree.geo.snapPlace
import org.json.JSONObject

/**
 * Persist weather place with **snapped** coords only (`clevertree.weather.v1`).
 */
object WeatherPrefsStore {
    private const val PREFS = "clevos_weather"
    private const val KEY = "clevertree.weather.v1"

    fun load(context: Context): WeatherPrefs? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            ?: return null
        return runCatching {
            val o = JSONObject(raw)
            val lat = o.getDouble("lat")
            val lon = o.getDouble("lon")
            val snapped = snapPlace(lat, lon, o.optString("place").ifBlank { null }) ?: return null
            WeatherPrefs(
                place = snapped.label,
                lat = snapped.lat,
                lon = snapped.lon,
                units = o.optString("units", "metric"),
                provider = o.optString("provider", "open-meteo"),
                view = o.optString("view", "week"),
            )
        }.getOrNull()
    }

    fun save(context: Context, prefs: WeatherPrefs?) {
        val sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs == null) {
            sp.edit().remove(KEY).apply()
            return
        }
        val snapped =
            Place.snap(prefs.lat, prefs.lon, prefs.place)
                ?: return
        val json =
            JSONObject()
                .put("place", snapped.label)
                .put("lat", snapped.lat)
                .put("lon", snapped.lon)
                .put("units", prefs.units)
                .put("provider", prefs.provider)
                .put("view", prefs.view)
                .toString()
        sp.edit().putString(KEY, json).apply()
    }
}
