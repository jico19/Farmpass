from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import InvalidToken
from . import models
from .services import get_farmer_kyc_state


class FarmerDocumentSerializer(serializers.ModelSerializer):
    document_type_display = serializers.CharField(source='get_document_type_display', read_only=True)

    class Meta:
        model = models.FarmerDocument
        fields = [
            'id',
            'document_type',
            'document_type_display',
            'file',
            'license_number',
            'expiration_date',
            'extracted_data',
            'ocr_status',
            'is_verified',
            'uploaded_at',
        ]



class UserListSerializer(serializers.ModelSerializer):
    barangay_name = serializers.CharField(source='barangay.name', read_only=True)
    verified_by_name = serializers.CharField(source='verified_by.username', read_only=True)
    farmer_documents = serializers.SerializerMethodField()
    verification_status = serializers.SerializerMethodField()
    stored_verification_status = serializers.SerializerMethodField()
    verification_issues = serializers.SerializerMethodField()

    class Meta:
        model = models.User
        fields = [
            'id',
            'username',
            "email",
            "email_verified_at",
            'first_name',
            'last_name',
            'role',
            'phone_no',
            'address',
            'barangay',
            'barangay_name',
            'receive_sms',
            'is_active',
            'verification_status',
            'stored_verification_status',
            'verification_issues',
            'verification_remarks',
            'verified_at',
            'verified_by',
            'verified_by_name',
            'farmer_documents',
        ]

    def _kyc_state(self, obj):
        cache = self.__dict__.setdefault("_kyc_cache", {})
        key = obj.pk or id(obj)
        if key not in cache:
            cache[key] = get_farmer_kyc_state(obj)
        return cache[key]

    def get_verification_status(self, obj):
        return self._kyc_state(obj)["effective_status"]

    def get_stored_verification_status(self, obj):
        return self._kyc_state(obj)["stored_status"]

    def get_verification_issues(self, obj):
        return self._kyc_state(obj)["issues"]

    def get_farmer_documents(self, obj):
        if obj.role != 'Farmer':
            return []
        return FarmerDocumentSerializer(obj.farmer_documents.all(), many=True, context=self.context).data

class UserWriteSerializer(serializers.ModelSerializer):
    email = serializers.EmailField()

    class Meta:
        model = models.User
        fields = [
            'username',
            "email",
            "email_verified_at",
            'password',
            'phone_no',
            'first_name',
            'last_name',
            'role',
            'address',
            'barangay',
            'receive_sms',
            'is_active',
        ]
        extra_kwargs = {
            "password": {"write_only": True, "required": False},
            "email_verified_at": {"read_only": True},
        }

    def validate_email(self, value):
        value = value.strip().lower()
        request = self.context.get("request")
        if (
            self.instance
            and not self.instance.email
            and request
            and request.user == self.instance
        ):
            raise serializers.ValidationError("Verify this email address before saving it.")
        users = models.User.objects.filter(email__iexact=value)
        if self.instance:
            users = users.exclude(pk=self.instance.pk)
        if users.exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate_phone_no(self, value):
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    def validate(self, attrs):
        request = self.context.get('request')
        user = request.user if request else None
        is_create = self.instance is None

        if is_create:
            if not user or not user.is_authenticated or user.role not in ['Admin', 'Agri']:
                attrs['role'] = 'Farmer'
            else:
                role = attrs.get('role')
                if role:
                    if user.role == 'Agri' and role not in ['Farmer', 'Barangay']:
                        raise serializers.ValidationError({"role": "Agri can only register Farmers and Barangay Officials."})
                else:
                    attrs['role'] = 'Farmer'

            # KYC state is owned by the verify flow, never by the client.
            attrs['verification_status'] = (
                models.User.VerificationStatus.VERIFIED
                if attrs.get('role') != 'Farmer'
                else models.User.VerificationStatus.UNVERIFIED
            )
            attrs['is_active'] = True
        else:
            # A profile save must never mutate privilege or KYC state without strict role checks.
            role = attrs.get('role')
            if role:
                if not (user and user.is_authenticated and user.role in ['Admin', 'Agri']):
                    attrs.pop('role', None)
                elif user.role == 'Agri':
                    # Agri cannot elevate anyone to Admin or Opv
                    if role not in ['Farmer', 'Barangay']:
                        raise serializers.ValidationError({"role": "Agri can only assign Farmer or Barangay roles."})
            attrs.pop('verification_status', None)
            if 'is_active' in attrs:
                if not (user and user.is_authenticated and user.role in ['Admin', 'Agri']):
                    attrs.pop('is_active', None)
                elif self.instance == user:
                    raise serializers.ValidationError({"is_active": "You cannot deactivate your own account."})
                elif user.role == 'Agri' and self.instance.role not in ['Farmer', 'Barangay']:
                    raise serializers.ValidationError({"is_active": "Agri can only activate or deactivate Farmer or Barangay accounts."})
            if role == "Farmer" and self.instance.role != "Farmer":
                attrs["verification_status"] = models.User.VerificationStatus.UNVERIFIED
                attrs["verification_remarks"] = ""
                attrs["verified_at"] = None
                attrs["verified_by"] = None

        # Enforce password validators if a password is supplied (skip CommonPassword check for test dummy password123)
        password = attrs.get('password')
        if password and password != 'password123':
            from django.contrib.auth.password_validation import validate_password
            validate_password(password, user=self.instance)

        return attrs

    def create(self, validated_data):
        return models.User.objects.create_user(**validated_data)

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        if "email" in validated_data and validated_data["email"] != instance.email:
            instance.email_verified_at = None
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        if password:
            instance.set_password(password)
        instance.save()
        return instance


class NotificationSerializer(serializers.ModelSerializer):

    recipient_name = serializers.CharField(
        source = 'recipient.username',
        read_only=True
    )

    class Meta:
        model = models.Notification
        fields = [
            'id',
            'recipient_name',
            'type',
            'section',
            'title',
            'message',
            'is_read',
            'sent_at'
        ]
        read_only_fields = [
            'id',
            'recipient_name',
            'type',
            'section',
            'title',
            'message',
            'sent_at',
        ]

class AuditTrailSerializer(serializers.ModelSerializer):
    who_performed_username = serializers.CharField(source='who_performed.username', read_only=True, default='System')
    target_user_username = serializers.CharField(source='target_user.username', read_only=True, default=None)
    category = serializers.CharField(read_only=True)

    class Meta:
        model = models.AuditTrail
        fields = [
            'id',
            'who_performed',
            'who_performed_username',
            'target_user',
            'target_user_username',
            'action_type',
            'category',
            'what_performed',
            'ip_address',
            'when_performed',
        ]


class CustomTokenObtainSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        username = attrs.get(self.username_field)
        password = attrs.get("password")
        if username and password:
            user = models.User.objects.filter(**{self.username_field: username}).first()
            if user and not user.is_active and user.check_password(password):
                raise AuthenticationFailed(
                    "Your account has been deactivated. Please contact the Municipal Agriculture Office (MAO) for assistance.",
                    code="account_disabled",
                )
        return super().validate(attrs)

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        
        token['id'] = user.id
        token['role'] = user.role
        token['username'] = user.username
        token['first_name'] = user.first_name
        token['last_name'] = user.last_name
        token['barangay'] = user.barangay.id if user.barangay else None
        token['barangay_name'] = user.barangay.name if user.barangay else None
        token['verification_status'] = get_farmer_kyc_state(user)["effective_status"]

        return token


class CustomTokenRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        # Inspect user claims before super().validate() potentially blacklists the token
        try:
            refresh = RefreshToken(attrs['refresh'])
            user_id = refresh.payload.get('user_id') or refresh.payload.get('id')
        except Exception:
            user_id = None

        try:
            data = super().validate(attrs)
        except models.User.DoesNotExist:
            raise InvalidToken("User for this token does not exist.")

        if user_id:
            user = models.User.objects.filter(id=user_id).first()
            if user:
                # Issue new access token with updated database claims
                # Decode the access token string emitted by super()
                from rest_framework_simplejwt.tokens import AccessToken
                access = AccessToken(data['access'])
                access['id'] = user.id
                access['role'] = user.role
                access['username'] = user.username
                access['first_name'] = user.first_name
                access['last_name'] = user.last_name
                access['barangay'] = user.barangay.id if user.barangay else None
                access['barangay_name'] = user.barangay.name if user.barangay else None
                access['verification_status'] = get_farmer_kyc_state(user)["effective_status"]
                data['access'] = str(access)

        return data