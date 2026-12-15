package service

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/xerr"

	qrcode "github.com/skip2/go-qrcode"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	WebLoginQRPrefix        = "dio_weblogin:"
	webLoginTTL             = 3 * time.Minute
	webLoginTokenBytes      = 32
	pbkdf2Scheme            = "pbkdf2_sha256"
	pbkdf2Iterations        = 210000
	pbkdf2SaltBytes         = 16
	pbkdf2KeyBytes          = 32
	minPasswordRunes        = 8
	maxPasswordRunes        = 72
	maxProfileNicknameRunes = 32
)

var (
	usernamePattern   = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{2,31}$`)
	dummyPasswordHash = mustDummyPasswordHash()
)

type WebLoginQRCodeDTO struct {
	Ticket    string    `json:"ticket"`
	Payload   string    `json:"payload"`
	QRImage   string    `json:"qr_image"`
	ExpiresAt time.Time `json:"expires_at"`
}

type WebLoginPollResult struct {
	Status    string    `json:"status"`
	ExpiresAt time.Time `json:"expires_at"`
	Token     string    `json:"token,omitempty"`
	ExpiresIn int64     `json:"expires_in,omitempty"`
	User      *UserDTO  `json:"user,omitempty"`
}

// RegisterWithPassword creates a standalone web user with username/password credentials.
func (s *AuthService) RegisterWithPassword(ctx context.Context, rawUsername string, password string, rawNickname string) (LoginResult, error) {
	username, err := normalizeUsername(rawUsername)
	if err != nil {
		return LoginResult{}, err
	}
	if err := validatePassword(password); err != nil {
		return LoginResult{}, err
	}
	nickname := strings.TrimSpace(rawNickname)
	if nickname == "" {
		nickname = username
	} else {
		nickname, err = validateNickname(nickname)
		if err != nil {
			return LoginResult{}, err
		}
	}

	passwordHash, err := hashPassword(password)
	if err != nil {
		return LoginResult{}, err
	}
	openID, err := newWebSyntheticOpenID()
	if err != nil {
		return LoginResult{}, err
	}

	var user model.User
	if err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing int64
		if err := tx.Model(&model.UserCredential{}).Where("username = ?", username).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return xerr.New(409, "username_exists", "username is already taken")
		}

		now := time.Now()
		user = model.User{
			OpenID:      openID,
			Nickname:    nickname,
			Status:      model.UserStatusNormal,
			LastLoginAt: &now,
		}
		if err := tx.Create(&user).Error; err != nil {
			return err
		}

		cred := model.UserCredential{
			UserID:       user.ID,
			Username:     username,
			PasswordHash: passwordHash,
		}
		if err := tx.Create(&cred).Error; err != nil {
			if isUniqueConstraintError(err) {
				return xerr.New(409, "username_exists", "username is already taken")
			}
			return err
		}

		var agency model.Agency
		err := tx.Where("status = ?", model.MemberStatusNormal).Order("id ASC").First(&agency).Error
		if err == nil {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.AgencyPointAccount{
				AgencyID: agency.ID,
				UserID:   user.ID,
				Balance:  0,
			}).Error; err != nil {
				return err
			}
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		return nil
	}); err != nil {
		return LoginResult{}, err
	}

	return s.loginResultForUser(ctx, user)
}

// LoginWithPassword authenticates an existing credential user using username and password.
func (s *AuthService) LoginWithPassword(ctx context.Context, rawUsername string, password string) (LoginResult, error) {
	username, err := normalizeUsername(rawUsername)
	if err != nil || password == "" || !utf8.ValidString(password) || utf8.RuneCountInString(password) > maxPasswordRunes {
		_ = verifyPassword(password, dummyPasswordHash)
		return LoginResult{}, xerr.New(401, "invalid_credentials", "username or password is incorrect")
	}

	var cred model.UserCredential
	if err := s.db.WithContext(ctx).Where("username = ?", username).First(&cred).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			_ = verifyPassword(password, dummyPasswordHash)
			return LoginResult{}, xerr.New(401, "invalid_credentials", "username or password is incorrect")
		}
		return LoginResult{}, err
	}
	if !verifyPassword(password, cred.PasswordHash) {
		return LoginResult{}, xerr.New(401, "invalid_credentials", "username or password is incorrect")
	}

	var user model.User
	if err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&user, cred.UserID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(401, "invalid_credentials", "username or password is incorrect")
			}
			return err
		}
		if user.Status == model.UserStatusDisabled {
			return xerr.New(403, "user_disabled", "user is disabled")
		}
		now := time.Now()
		if err := tx.Model(&user).Update("last_login_at", &now).Error; err != nil {
			return err
		}
		user.LastLoginAt = &now
		return nil
	}); err != nil {
		return LoginResult{}, err
	}

	return s.loginResultForUser(ctx, user)
}

// SetOrChangePassword binds a username and password to a WeChat user, or rotates the password for a credentialed user.
func (s *AuthService) SetOrChangePassword(ctx context.Context, userID uint64, rawUsername string, currentPassword string, newPassword string) (UserDTO, error) {
	if userID == 0 {
		return UserDTO{}, xerr.New(401, "invalid_token", "invalid token")
	}
	if err := validatePassword(newPassword); err != nil {
		return UserDTO{}, err
	}
	newHash, err := hashPassword(newPassword)
	if err != nil {
		return UserDTO{}, err
	}

	var user model.User
	if err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&user, userID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(404, "user_not_found", "user not found")
			}
			return err
		}
		if user.Status != model.UserStatusNormal {
			return xerr.New(403, "user_disabled", "user is disabled")
		}

		var cred model.UserCredential
		credErr := tx.Where("user_id = ?", userID).First(&cred).Error
		if errors.Is(credErr, gorm.ErrRecordNotFound) {
			username, err := normalizeUsername(rawUsername)
			if err != nil {
				return err
			}
			var existing int64
			if err := tx.Model(&model.UserCredential{}).Where("username = ?", username).Count(&existing).Error; err != nil {
				return err
			}
			if existing > 0 {
				return xerr.New(409, "username_exists", "username is already taken")
			}
			if err := tx.Create(&model.UserCredential{
				UserID:       userID,
				Username:     username,
				PasswordHash: newHash,
			}).Error; err != nil {
				if isUniqueConstraintError(err) {
					return xerr.New(409, "username_exists", "username is already taken")
				}
				return err
			}
			return nil
		}
		if credErr != nil {
			return credErr
		}

		if currentPassword == "" || !verifyPassword(currentPassword, cred.PasswordHash) {
			return xerr.New(401, "invalid_current_password", "current password is incorrect")
		}
		return tx.Model(&cred).Update("password_hash", newHash).Error
	}); err != nil {
		return UserDTO{}, err
	}

	return s.buildUserDTO(ctx, user)
}

// UpdateProfile updates the authenticated user's display nickname.
func (s *AuthService) UpdateProfile(ctx context.Context, userID uint64, rawNickname string) (UserDTO, error) {
	if userID == 0 {
		return UserDTO{}, xerr.New(401, "invalid_token", "invalid token")
	}
	nickname, err := validateNickname(rawNickname)
	if err != nil {
		return UserDTO{}, err
	}

	var user model.User
	if err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&user, userID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(404, "user_not_found", "user not found")
			}
			return err
		}
		if user.Status != model.UserStatusNormal {
			return xerr.New(403, "user_disabled", "user is disabled")
		}
		if err := tx.Model(&user).Update("nickname", nickname).Error; err != nil {
			return err
		}
		user.Nickname = nickname
		return nil
	}); err != nil {
		return UserDTO{}, err
	}

	return s.buildUserDTO(ctx, user)
}

// CreateWebLoginQRCode generates a short-lived QR ticket for WeChat miniprogram scan login.
func (s *AuthService) CreateWebLoginQRCode(ctx context.Context) (WebLoginQRCodeDTO, error) {
	ticketSecret, err := randomWebLoginToken()
	if err != nil {
		return WebLoginQRCodeDTO{}, err
	}
	qrSecret, err := randomWebLoginToken()
	if err != nil {
		return WebLoginQRCodeDTO{}, err
	}

	expiresAt := time.Now().Add(webLoginTTL)
	record := model.WebLoginTicket{
		TicketHash:  tokenHash(ticketSecret),
		QRTokenHash: tokenHash(qrSecret),
		Status:      model.WebLoginStatusPending,
		ExpiresAt:   expiresAt,
	}
	if err := s.db.WithContext(ctx).Create(&record).Error; err != nil {
		return WebLoginQRCodeDTO{}, err
	}

	payload := WebLoginQRPrefix + qrSecret
	png, err := qrcode.Encode(payload, qrcode.Medium, 512)
	if err != nil {
		return WebLoginQRCodeDTO{}, err
	}

	return WebLoginQRCodeDTO{
		Ticket:    ticketSecret,
		Payload:   payload,
		QRImage:   "data:image/png;base64," + base64.StdEncoding.EncodeToString(png),
		ExpiresAt: expiresAt,
	}, nil
}

// ConfirmWebLogin binds the authenticated miniprogram user to a pending Web login QR ticket.
func (s *AuthService) ConfirmWebLogin(ctx context.Context, userID uint64, rawQRToken string) error {
	if userID == 0 {
		return xerr.New(401, "invalid_token", "invalid token")
	}
	qrSecret, err := validateWebLoginToken(rawQRToken, true)
	if err != nil {
		return err
	}

	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var user model.User
		if err := tx.Select("id", "status").First(&user, userID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(401, "invalid_token", "invalid token")
			}
			return err
		}
		if user.Status != model.UserStatusNormal {
			return xerr.New(403, "user_disabled", "user is disabled")
		}

		var ticket model.WebLoginTicket
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("qr_token_hash = ?", tokenHash(qrSecret)).
			First(&ticket).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(404, "web_login_not_found", "web login QR code was not found")
			}
			return err
		}

		now := time.Now()
		if now.After(ticket.ExpiresAt) || ticket.Status == model.WebLoginStatusExpired {
			return xerr.New(410, "web_login_expired", "web login QR code has expired")
		}
		if ticket.Status != model.WebLoginStatusPending {
			return xerr.New(409, "web_login_already_used", "web login QR code has already been used")
		}

		return tx.Model(&ticket).Updates(map[string]any{
			"status":       model.WebLoginStatusConfirmed,
			"user_id":      userID,
			"confirmed_at": &now,
		}).Error
	})
}

// PollWebLogin checks the status of a browser QR login ticket and exchanges confirmed tickets for a one-time JWT.
func (s *AuthService) PollWebLogin(ctx context.Context, rawTicket string) (WebLoginPollResult, error) {
	ticketSecret, err := validateWebLoginToken(rawTicket, false)
	if err != nil {
		return WebLoginPollResult{}, err
	}

	var result WebLoginPollResult
	var loggedInUser model.User
	var shouldMint bool
	if err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var ticket model.WebLoginTicket
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("ticket_hash = ?", tokenHash(ticketSecret)).
			First(&ticket).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(404, "web_login_not_found", "web login ticket was not found")
			}
			return err
		}

		now := time.Now()
		result.ExpiresAt = ticket.ExpiresAt
		if ticket.Status == model.WebLoginStatusConsumed || ticket.Status == model.WebLoginStatusExpired {
			result.Status = model.WebLoginStatusExpired
			return nil
		}
		if now.After(ticket.ExpiresAt) {
			if err := tx.Model(&ticket).Update("status", model.WebLoginStatusExpired).Error; err != nil {
				return err
			}
			result.Status = model.WebLoginStatusExpired
			return nil
		}
		if ticket.Status == model.WebLoginStatusPending {
			result.Status = model.WebLoginStatusPending
			return nil
		}
		if ticket.Status != model.WebLoginStatusConfirmed || ticket.UserID == 0 {
			result.Status = model.WebLoginStatusExpired
			return nil
		}

		if err := tx.First(&loggedInUser, ticket.UserID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return xerr.New(401, "invalid_token", "invalid token")
			}
			return err
		}
		if loggedInUser.Status != model.UserStatusNormal {
			return xerr.New(403, "user_disabled", "user is disabled")
		}
		if err := tx.Model(&ticket).Updates(map[string]any{
			"status":      model.WebLoginStatusConsumed,
			"consumed_at": &now,
		}).Error; err != nil {
			return err
		}
		if err := tx.Model(&loggedInUser).Update("last_login_at", &now).Error; err != nil {
			return err
		}
		loggedInUser.LastLoginAt = &now
		shouldMint = true
		return nil
	}); err != nil {
		return WebLoginPollResult{}, err
	}

	if !shouldMint {
		return result, nil
	}

	loginRes, err := s.loginResultForUser(ctx, loggedInUser)
	if err != nil {
		return WebLoginPollResult{}, err
	}
	userDTO := loginRes.User
	return WebLoginPollResult{
		Status:    model.WebLoginStatusConfirmed,
		ExpiresAt: result.ExpiresAt,
		Token:     loginRes.Token,
		ExpiresIn: loginRes.ExpiresIn,
		User:      &userDTO,
	}, nil
}

func (s *AuthService) loginResultForUser(ctx context.Context, user model.User) (LoginResult, error) {
	userDTO, err := s.buildUserDTO(ctx, user)
	if err != nil {
		return LoginResult{}, err
	}
	token, err := s.jwtManager.Sign(user.ID)
	if err != nil {
		return LoginResult{}, err
	}
	return LoginResult{
		Token:     token,
		ExpiresIn: int64(s.jwtManager.TTL().Seconds()),
		User:      userDTO,
	}, nil
}

func normalizeUsername(raw string) (string, error) {
	username := strings.ToLower(strings.TrimSpace(raw))
	if !usernamePattern.MatchString(username) {
		return "", xerr.New(400, "invalid_username", "username must be 3-32 lowercase letters, digits, or _.- starting with a letter or digit")
	}
	return username, nil
}

func validatePassword(password string) error {
	if !utf8.ValidString(password) {
		return xerr.New(400, "weak_password", "password contains invalid UTF-8")
	}
	runeCount := utf8.RuneCountInString(password)
	if runeCount < minPasswordRunes || runeCount > maxPasswordRunes {
		return xerr.New(400, "weak_password", "password must be between 8 and 72 characters")
	}
	var hasLetter, hasDigit bool
	for _, r := range password {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z'):
			hasLetter = true
		case r >= '0' && r <= '9':
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return xerr.New(400, "weak_password", "password must include both letters and numbers")
	}
	return nil
}

func validateNickname(raw string) (string, error) {
	nickname := strings.TrimSpace(raw)
	if nickname == "" || !utf8.ValidString(nickname) || utf8.RuneCountInString(nickname) > maxProfileNicknameRunes {
		return "", xerr.New(400, "invalid_nickname", "nickname must be between 1 and 32 characters")
	}
	return nickname, nil
}

func hashPassword(password string) (string, error) {
	salt := make([]byte, pbkdf2SaltBytes)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate password salt: %w", err)
	}
	key, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iterations, pbkdf2KeyBytes)
	if err != nil {
		return "", fmt.Errorf("derive password key: %w", err)
	}
	return fmt.Sprintf(
		"%s$%d$%s$%s",
		pbkdf2Scheme,
		pbkdf2Iterations,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(key),
	), nil
}

func verifyPassword(password string, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != pbkdf2Scheme {
		return false
	}
	iterations, err := strconv.Atoi(parts[1])
	if err != nil || iterations < 10000 || iterations > 2000000 {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[2])
	if err != nil || len(salt) == 0 {
		return false
	}
	expected, err := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil || len(expected) == 0 {
		return false
	}
	derived, err := pbkdf2.Key(sha256.New, password, salt, iterations, len(expected))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(derived, expected) == 1
}

func mustDummyPasswordHash() string {
	hash, err := hashPassword("DummyPassw0rd!Check")
	if err != nil {
		panic(err)
	}
	return hash
}

func newWebSyntheticOpenID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate synthetic openid: %w", err)
	}
	return "web:" + hex.EncodeToString(raw[:]), nil
}

func randomWebLoginToken() (string, error) {
	var raw [webLoginTokenBytes]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate web login token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw[:]), nil
}

func validateWebLoginToken(raw string, allowPrefix bool) (string, error) {
	token := strings.TrimSpace(raw)
	if allowPrefix {
		token = strings.TrimPrefix(token, WebLoginQRPrefix)
	}
	decoded, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(decoded) != webLoginTokenBytes {
		return "", xerr.New(400, "invalid_web_login_token", "web login token is invalid")
	}
	return token, nil
}

func isUniqueConstraintError(err error) bool {
	if isMySQLDuplicate(err) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unique constraint failed") || strings.Contains(msg, "duplicate entry")
}
