package net.clevertree.clevos.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import chat.clevertree.geo.WeatherConfig
import chat.clevertree.geo.WeatherView
import chat.clevertree.geo.WeatherViewMode
import net.clevertree.clevos.WeatherPrefsStore

/** Home weather with persisted snapped prefs. */
@Composable
fun HomeWeather(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var prefs by remember { mutableStateOf(WeatherPrefsStore.load(context)) }
    WeatherView(
        config = WeatherConfig(view = WeatherViewMode.WEEK),
        modifier = modifier,
        savedPrefs = prefs,
        onPrefsChange = {
            WeatherPrefsStore.save(context, it)
            prefs = it
        },
    )
}
