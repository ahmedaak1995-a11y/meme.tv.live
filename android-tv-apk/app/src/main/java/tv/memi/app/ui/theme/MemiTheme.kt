package tv.memi.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val MemiBackground = Color(0xFF0B0D12)
val MemiSurface = Color(0xFF12151C)
val MemiSurfaceVariant = Color(0xFF1A1E28)
val MemiPrimary = Color(0xFF2563EB)
val MemiSuccess = Color(0xFF10B981)
val MemiBorder = Color(0x1FFFFFFF)
val MemiTextPrimary = Color(0xFFF8FAFC)
val MemiTextSecondary = Color(0xFF94A3B8)

private val MemiDarkColorScheme = darkColorScheme(
    primary = MemiPrimary,
    onPrimary = Color.White,
    secondary = MemiSuccess,
    onSecondary = Color.White,
    background = MemiBackground,
    onBackground = MemiTextPrimary,
    surface = MemiSurface,
    onSurface = MemiTextPrimary,
    surfaceVariant = MemiSurfaceVariant,
    onSurfaceVariant = MemiTextSecondary,
    outline = MemiBorder
)

@Composable
fun MemiTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = MemiDarkColorScheme,
        content = content
    )
}
